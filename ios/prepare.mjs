import {readFileSync,writeFileSync,mkdirSync, readdirSync} from "node:fs";
import {Script} from "node:vm";
const out="build/ios/ui/";
mkdirSync(out,{recursive:true});
const read=name=>readFileSync("ui/"+name,"utf8").replaceAll("\r","");
const files={
  "index.html":read("index.html")
    .replace("<title>",'<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; script-src \'self\'; style-src \'self\' \'unsafe-inline\'; img-src data: blob:; media-src blob:; base-uri \'none\'; form-action \'none\'"><title>')
    .replace('<script defer src="app.js">','<script defer src="bridge.js"></script>\n<script defer src="app.js">')
    .replace(/^.*(?:telegram|id="(?:qr|vpn|loginUpdate|voice)").*\n/gim,"")
    .replace(/<div id="updateNotice"[^]*?<\/div>/,"")
    .replace(/<details hidden id="delivery"[^]*?<\/details>/,"")
    .replace(/<label .*id="direct".*/,'<input type="checkbox" id="direct" checked hidden>')
    .replace("Запомнить вход и WireGuard","Запомнить вход в Связке ключей")
    .replace("Забыть вход и отключить встроенный VPN","Забыть вход")
    .replace("Или включите VPN на телефоне.","Укажите адрес сервера.")
    .replace("Сканировать QR-код PIM Server","Открыть QR-код PIM Server"),
  "app.js":read("app.js").replace(/^\/\/ @android\n[^]*?^\/\/ @end\n/gm,"").replace(/^\/\/ @ios /gm,""),
  "style.css":read("style.css").replace(/^#tgPanel.*\n/gm,"")+"\ninput,textarea{font-size:16px}\n",
  "bridge.js":readFileSync("ios/bridge.js","utf8"),
  "assistant.js":read("assistant.js"),
  "calls.js":read("calls.js"),
  "calls.css":read("calls.css")
};
for(const [name,source] of Object.entries(files)){
  if(/wireguard|telegram|tgPanel|@android|@end|installUpdate|scanWireGuard/i.test(source)) throw Error(name);
  if(name.endsWith(".js")) new Script(source,{filename:name});
  writeFileSync(out+name,source);
}
for(const name of readdirSync(out)) if(!(name in files)) throw Error("Unexpected asset "+name);
for(const [,id] of files["app.js"].matchAll(/\$\("(\w+)"\)/g)){
  if(id!=="serverTrust" && !files["index.html"].includes('id="'+id+'"'))throw Error("Missing "+id);
}
