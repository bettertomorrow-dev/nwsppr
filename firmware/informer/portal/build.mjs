import {readFile,writeFile,mkdir} from "node:fs/promises";
import {createRequire} from "node:module";
import {fileURLToPath} from "node:url";
import path from "node:path";
const dir=path.dirname(fileURLToPath(import.meta.url));
const require=createRequire(path.resolve(dir,"../../../renderer/package.json"));
const Mustache=require("mustache");
export async function build(output){
 const [template,css,js,logo,connection]=await Promise.all(["page.mustache","style.css","page.js","logo.svg","connection.mjs"].map(f=>readFile(path.join(dir,f),"utf8")));
 const html=Mustache.render(template,{css,js:connection.replace(/^export /gm,"")+"\n"+js,logo,currentYear:new Date().getFullYear()});
 if(Buffer.byteLength(html)>65536) throw Error("portal exceeds 64 KiB");
 if(output){await mkdir(path.dirname(path.resolve(output)),{recursive:true});await writeFile(output,html)}
 return html;
}
if(process.argv[1]===fileURLToPath(import.meta.url)) await build(process.argv[2]||path.resolve(dir,"build/index.html"));
