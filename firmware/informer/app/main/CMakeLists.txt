idf_component_register(SRCS "main.cc" "button_audio.cc" "../../vendor/esp_codec_dev/es8311.c" "../../vendor/esp_codec_dev/esp_codec_dev_vol.c" "../../battery.cc" "../../config_store.cc" "../../panel_sequence.cc" "../../panel_esp.cc" "../../frame_validation.cc" "../../network_fetch.cc" "../../local_screen.cc" "../../setup_mode.cc" "../../vendor/qrcode/qrcodegen.c"
 EMBED_FILES "${CMAKE_BINARY_DIR}/setup.html"
 INCLUDE_DIRS "../.." "../../vendor/qrcode" "../../vendor/esp_codec_dev"
 REQUIRES bootloader_support esp_driver_gpio esp_driver_spi esp_driver_i2c esp_driver_i2s esp_adc esp_wifi esp_event esp_netif nvs_flash esp_http_server esp_timer esp_system esp_hw_support freertos mbedtls lwip)

if(INFORMER_DIAGNOSTIC)
 target_compile_definitions(${COMPONENT_LIB} PRIVATE INFORMER_DIAGNOSTIC=1)
endif()
if(INFORMER_TIMER_PROOF)
 target_compile_definitions(${COMPONENT_LIB} PRIVATE INFORMER_TIMER_PROOF=1)
endif()

if(INFORMER_AUDIO_PROOF)
 target_compile_definitions(${COMPONENT_LIB} PRIVATE INFORMER_AUDIO_PROOF=1)
endif()
