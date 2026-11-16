export function parseConnection(input){
 const match=/^http:\/\/((?:0|[1-9]\d{0,2})(?:\.(?:0|[1-9]\d{0,2})){3}):([1-9][0-9]*)\/\?token=([^&#]*)$/.exec(input.replace(/^[\x09-\x0d ]+|[\x09-\x0d ]+$/g,""));
 if(!match||match[1].split(".").some(n=>+n>255)||+match[2]<1||+match[2]>65535)return null;
 try{const token=decodeURIComponent(match[3]);if(!/^[\x21-\x7e]{1,255}$/.test(token))return null;return {endpoint:`http://${match[1]}:${match[2]}/v1/frame`,token}}catch{return null}
}

export function connectionError(input){
 const value=input.replace(/^[\x09-\x0d ]+|[\x09-\x0d ]+$/g,"");if(!value||parseConnection(value))return "";
 const help="Paste the complete connection string from /connect in your bot.";
 let url;try{url=new URL(value)}catch{return "Invalid connection string. "+help}
 const port=/^http:\/\/[^/?#]+:[0-9]+(?:[/?#]|$)/.test(value),token=!!url.searchParams.get("token");
 if(url.protocol==="http:"&&!port&&!token)return "A server address alone is not enough. Include the port and token. "+help;
 if(url.protocol==="http:"&&!port)return "The server port is missing. "+help;
 if(!token)return "The connection token is missing. "+help;
 return "Invalid connection string. Use http://IP_ADDRESS:PORT/?token=TOKEN from /connect in your bot.";
}
