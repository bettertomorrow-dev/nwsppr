#include "button_audio.h"
#include "button_audio_lifecycle.h"
#include "button_audio_pcm.h"
#include "driver/gpio.h"
#include "driver/i2c_master.h"
#include "driver/i2s_std.h"
#include "es8311_codec.h"
#include "esp_log.h"
#include "esp_timer.h"
#include "freertos/FreeRTOS.h"
#include "freertos/task.h"
#include <cstdlib>
#include <initializer_list>

namespace {
portMUX_TYPE lock = portMUX_INITIALIZER_UNLOCKED;
ButtonAudioState state;
TaskHandle_t task;
bool done = true;
bool quiescent = true;
bool disabled = false;
i2c_master_dev_handle_t dev;
int64_t deadline;
bool control_failed;
int first_i2c_error, first_i2c_reg;
bool first_i2c_read;
int remaining() {
  int64_t ms = (deadline - esp_timer_get_time()) / 1000;
  return ms > 0 ? int(ms > 20 ? 20 : ms) : 0;
}
bool cancelled() {
  portENTER_CRITICAL(&lock);
  bool v = state.cancelled;
  portEXIT_CRITICAL(&lock);
  return v;
}
int transaction(bool read, int reg, void *data) {
  int ms = remaining();
  if (control_failed || cancelled() || !ms) {
    control_failed = true;
    return ESP_CODEC_DEV_WRITE_FAIL;
  }
  uint8_t r = uint8_t(reg), bytes[2] = {r, 0};
  if (!read)
    bytes[1] = *static_cast<uint8_t *>(data);
  esp_err_t e = read ? i2c_master_transmit_receive(
                           dev, &r, 1, static_cast<uint8_t *>(data), 1, ms)
                     : i2c_master_transmit(dev, bytes, 2, ms);
  if (e != ESP_OK) {
    control_failed = true;
    first_i2c_error = int(e);
    first_i2c_reg = reg;
    first_i2c_read = read;
  }
  return e == ESP_OK ? ESP_CODEC_DEV_OK : ESP_CODEC_DEV_WRITE_FAIL;
}
bool ctrl_open(const audio_codec_ctrl_if_t *) { return true; }
int ctrl_read(const audio_codec_ctrl_if_t *, int reg, int len, void *data,
              int n) {
  return len == 1 && n == 1 ? transaction(true, reg, data)
                            : ESP_CODEC_DEV_INVALID_ARG;
}
int ctrl_write(const audio_codec_ctrl_if_t *, int reg, int len, void *data,
               int n) {
  return len == 1 && n == 1 ? transaction(false, reg, data)
                            : ESP_CODEC_DEV_INVALID_ARG;
}
audio_codec_ctrl_if_t ctrl = {nullptr, ctrl_open, ctrl_read, ctrl_write,
                              nullptr};
bool amp_off() {
  bool ok = gpio_hold_dis(GPIO_NUM_46) == ESP_OK;
  ok = (gpio_set_level(GPIO_NUM_46, 0) == ESP_OK) && ok;
  ok = (gpio_hold_en(GPIO_NUM_46) == ESP_OK) && ok;
  return ok;
}
void worker(void *) {
  bool cleaned = true;
  for (;;) {
    ulTaskNotifyTake(pdTRUE, portMAX_DELAY);
    portENTER_CRITICAL(&lock);
    bool stop = state.cancelled;
    bool run = state.begin(esp_timer_get_time());
    bool stale = state.expired(esp_timer_get_time());
    auto kind = state.kind;
    int64_t started = state.recognized_us;
    portEXIT_CRITICAL(&lock);
    if (stop || stale) {
      if (stale && !stop)
        ESP_LOGW("button_audio", "Cue expired before audio start");
      break;
    }
    if (!run)
      continue;
    deadline = started + 500000;
    control_failed = false;
    first_i2c_error = 0;
    first_i2c_reg = -1;
    first_i2c_read = false;
    const char *stage = "pre-init";
    int stage_error = 0;
    i2c_master_bus_handle_t bus = nullptr;
    i2s_chan_handle_t tx = nullptr;
    const audio_codec_if_t *codec = nullptr;
    bool enabled = false;
    int64_t amp_time = 0, write_time = 0;
    const auto result = RunButtonAudioLifecycle(
        [&]() {
          portENTER_CRITICAL(&lock);
          bool power_on = !state.cancelled;
          if (power_on) {
            gpio_hold_dis(GPIO_NUM_42);
            gpio_set_level(GPIO_NUM_42, 1);
          }
          portEXIT_CRITICAL(&lock);
          i2c_master_bus_config_t bc = {};
          bc.i2c_port = I2C_NUM_0;
          bc.sda_io_num = GPIO_NUM_47;
          bc.scl_io_num = GPIO_NUM_48;
          bc.clk_source = I2C_CLK_SRC_DEFAULT;
          bc.flags.enable_internal_pullup = true;
          i2c_device_config_t dc = {};
          dc.dev_addr_length = I2C_ADDR_BIT_LEN_7;
          dc.device_address = ES8311_CODEC_DEFAULT_ADDR >> 1;
          dc.scl_speed_hz = 400000;
          i2s_chan_config_t cc =
              I2S_CHANNEL_DEFAULT_CONFIG(I2S_NUM_AUTO, I2S_ROLE_MASTER);
          cc.dma_desc_num = 4;
          cc.dma_frame_num = 128;
          cc.auto_clear_after_cb = true;
          i2s_std_config_t sc = {};
          sc.clk_cfg = I2S_STD_CLK_DEFAULT_CONFIG(16000);
          sc.slot_cfg = I2S_STD_PHILIPS_SLOT_DEFAULT_CONFIG(
              I2S_DATA_BIT_WIDTH_16BIT, I2S_SLOT_MODE_MONO);
          sc.gpio_cfg.mclk = GPIO_NUM_14;
          sc.gpio_cfg.bclk = GPIO_NUM_15;
          sc.gpio_cfg.ws = GPIO_NUM_38;
          sc.gpio_cfg.dout = GPIO_NUM_45;
          sc.gpio_cfg.din = I2S_GPIO_UNUSED;
          bool ok = power_on && remaining() && !cancelled();
          auto step = [&](const char *name, esp_err_t error) {
            if (error != ESP_OK) {
              stage = name;
              stage_error = int(error);
              return false;
            }
            return true;
          };
          if (ok)
            ok = step("i2c_bus", i2c_new_master_bus(&bc, &bus));
          if (ok)
            ok = step("i2c_device", i2c_master_bus_add_device(bus, &dc, &dev));
          if (ok)
            ok = step("i2s_channel", i2s_new_channel(&cc, &tx, nullptr));
          if (ok)
            ok = step("i2s_config", i2s_channel_init_std_mode(tx, &sc));
          if (ok)
            ok = step("i2s_enable", i2s_channel_enable(tx));
          if (ok) {
            enabled = true;
            es8311_codec_cfg_t cfg = {};
            cfg.ctrl_if = &ctrl;
            cfg.codec_mode = ESP_CODEC_DEV_WORK_MODE_DAC;
            cfg.pa_pin = -1;
            cfg.use_mclk = true;
            stage = "codec_open";
            codec = es8311_codec_new(&cfg);
            ok = codec && !control_failed;
          }
          if (ok) {
            esp_codec_dev_sample_info_t fs = {};
            fs.sample_rate = 16000;
            fs.channel = 1;
            fs.bits_per_sample = 16;
            stage = "codec_config";
            ok = codec->set_fs(codec, &fs) == 0 && !control_failed &&
                 codec->enable(codec, true) == 0 && !control_failed &&
                 codec->set_vol(codec, -20) == 0 && !control_failed &&
                 codec->mute(codec, false) == 0 && !control_failed;
          }
          if (ok)
            stage = "amp_start";
          portENTER_CRITICAL(&lock);
          if (ok && !state.cancelled &&
              esp_timer_get_time() - started < kButtonAudioInitWindowUs) {
            gpio_hold_dis(GPIO_NUM_46);
            gpio_set_level(GPIO_NUM_46, 1);
            amp_time = esp_timer_get_time();
          } else
            ok = false;
          portEXIT_CRITICAL(&lock);
          return ok;
        },
        [&]() {
          stage = "amp_settle";
          if (!RunButtonAudioSettle(
                  []() { return esp_timer_get_time(); },
                  []() { return cancelled() || !remaining(); },
                  []() { vTaskDelay(pdMS_TO_TICKS(10)); }))
            return false;
          stage = "pcm_write";
          bool ok = true;
          size_t n = kind == ButtonCue::Short ? kShortSamples : kLongSamples;
          for (size_t offset = 0; ok && offset < n; offset += 64) {
            int16_t samples[64];
            size_t count = n - offset < 64 ? n - offset : 64;
            for (size_t i = 0; i < count; ++i)
              samples[i] = ButtonAudioSample(kind, offset + i);
            size_t written = 0;
            int ms = remaining();
            if (!write_time) {
              const int64_t submit = esp_timer_get_time();
              const int start_ms = ButtonAudioStartRemainingMs(started, submit);
              if (start_ms < ms)
                ms = start_ms;
              if (ms)
                write_time = submit;
            }
            esp_err_t error = ESP_OK;
            if (ms && !cancelled())
              error = i2s_channel_write(tx, samples, count * sizeof(int16_t),
                                        &written, ms);
            ok = ms && !cancelled() && error == ESP_OK &&
                 written == count * sizeof(int16_t);
            if (!ok)
              stage_error = int(error);
          }
          return ok;
        },
        [&]() {
          {
            stage = "dma_drain";
            // Four 128-frame DMA buffers take 32 ms at 16 kHz.
            int64_t left = (deadline - esp_timer_get_time()) / 1000;
            if (left < 40)
              return false;
            vTaskDelay(pdMS_TO_TICKS(40));
          }
          return true;
        },
        [&]() {
          portENTER_CRITICAL(&lock);
          bool cleanup_ok = amp_off();
          portEXIT_CRITICAL(&lock);
          if (codec) {
            if (!cancelled() && remaining())
              codec->mute(codec, true);
            codec->close(codec);
            free(const_cast<audio_codec_if_t *>(codec));
          }
          bool tx_stopped = true;
          if (enabled)
            tx_stopped = i2s_channel_disable(tx) == ESP_OK;
          if (!tx_stopped)
            cleanup_ok = false;
          if (tx && tx_stopped && i2s_del_channel(tx) != ESP_OK)
            cleanup_ok = false;
          bool device_removed = true;
          if (dev) {
            device_removed = i2c_master_bus_rm_device(dev) == ESP_OK;
            if (device_removed)
              dev = nullptr;
            else
              cleanup_ok = false;
          }
          if (bus && device_removed && i2c_del_master_bus(bus) != ESP_OK)
            cleanup_ok = false;
          // Preserve the supply and pins if a driver still owns a producer.
          if (!cleanup_ok)
            return false;
          for (gpio_num_t pin : {GPIO_NUM_14, GPIO_NUM_15, GPIO_NUM_38,
                                 GPIO_NUM_45, GPIO_NUM_47, GPIO_NUM_48}) {
            if (gpio_reset_pin(pin) != ESP_OK ||
                gpio_set_direction(pin, GPIO_MODE_DISABLE) != ESP_OK ||
                gpio_set_pull_mode(pin, GPIO_FLOATING) != ESP_OK)
              cleanup_ok = false;
          }
          if (!cleanup_ok)
            return false;
          if (gpio_set_level(GPIO_NUM_42, 0) != ESP_OK ||
              gpio_hold_en(GPIO_NUM_42) != ESP_OK)
            return false;
          return true;
        },
        []() { return cancelled(); });
    ESP_LOGI("button_audio",
             "recognition_us=%lld amp_after_us=%lld write_after_us=%lld "
             "end_after_us=%lld",
             static_cast<long long>(started),
             static_cast<long long>(amp_time ? amp_time - started : -1),
             static_cast<long long>(write_time ? write_time - started : -1),
             static_cast<long long>(esp_timer_get_time() - started));
    cleaned = result.cleanup_ok;
    if (!result.cue_ok || !result.cleanup_ok)
      ESP_LOGW("button_audio",
               "cue_ok=%d cleanup_ok=%d stage=%s error=%d first_i2c_error=%d "
               "reg=%d read=%d",
               result.cue_ok, result.cleanup_ok, stage, stage_error,
               first_i2c_error, first_i2c_reg, first_i2c_read);
    break;
  }
  portENTER_CRITICAL(&lock);
  if (!cleaned)
    state.cancel();
  quiescent = cleaned;
  done = true;
  task = nullptr;
  portEXIT_CRITICAL(&lock);
  vTaskDelete(nullptr);
}
} // namespace
bool StartButtonAudio() {
  portENTER_CRITICAL(&lock);
  if (disabled || !done || !quiescent) {
    portEXIT_CRITICAL(&lock);
    return false;
  }
  state = ButtonAudioState{};
  done = false;
  portEXIT_CRITICAL(&lock);
  // Creation may block; publish only under the lock and deliver any cancel
  // that arrived while no task handle was available.
  TaskHandle_t created = nullptr;
  const bool created_ok =
      xTaskCreate(worker, "button_audio", 4096, nullptr, 5, &created) == pdPASS;
  portENTER_CRITICAL(&lock);
  if (created_ok) {
    task = created;
    if (state.notify_after_create(disabled))
      xTaskNotifyGive(task);
  } else {
    done = true;
    task = nullptr;
  }
  portEXIT_CRITICAL(&lock);
  if (!created_ok) {
    ESP_LOGE("button_audio", "Audio task creation failed");
    return false;
  }
  return true;
}
void TryPlayButtonCue(ButtonCue cue) {
  portENTER_CRITICAL(&lock);
  bool notify = task && state.recognize(cue, esp_timer_get_time());
  if (notify)
    xTaskNotifyGive(task);
  portEXIT_CRITICAL(&lock);
  if (!notify)
    ESP_LOGW("button_audio", "Cue dispatch failed");
}
void ReleaseButtonAudioBatteryGate() {
  portENTER_CRITICAL(&lock);
  state.release_gate();
  if (task)
    xTaskNotifyGive(task);
  portEXIT_CRITICAL(&lock);
}
bool StopButtonAudio() {
  const int64_t end = esp_timer_get_time() + 500000;
  // Allow an already recognized cue to finish on an immediate veto path.
  while (esp_timer_get_time() < end - 50000) {
    portENTER_CRITICAL(&lock);
    const bool finished = done;
    const bool safe = quiescent;
    const bool pending = state.cue && state.gate && !state.cancelled;
    portEXIT_CRITICAL(&lock);
    if (finished)
      return safe;
    if (!pending)
      break;
    vTaskDelay(pdMS_TO_TICKS(10));
  }
  portENTER_CRITICAL(&lock);
  state.cancel();
  const bool amp_safe = amp_off();
  if (task)
    xTaskNotifyGive(task);
  portEXIT_CRITICAL(&lock);
  do {
    portENTER_CRITICAL(&lock);
    const bool finished = done;
    const bool safe = quiescent;
    portEXIT_CRITICAL(&lock);
    if (finished)
      return safe && amp_safe;
    vTaskDelay(pdMS_TO_TICKS(10));
  } while (esp_timer_get_time() < end);
  return false;
}

void DisableButtonAudio() {
  portENTER_CRITICAL(&lock);
  disabled = true;
  state.cancel();
  amp_off();
  if (task)
    xTaskNotifyGive(task);
  portEXIT_CRITICAL(&lock);
}
