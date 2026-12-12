// DEV-ONLY ORIGINS: Deploy par is file ko delete kar sakte hain (bina kisi aur file ko edit kiye)
const DEV_LOCAL_HOSTS = new Set(["localhost", "127.0.0.1"]);
const DEV_TUNNEL_SUFFIXES = [".pinggy.link", ".pinggy.io", ".trycloudflare.com", ".loca.lt"];

export function isDevOriginAllowed(parsedUrl) {
  if (DEV_LOCAL_HOSTS.has(parsedUrl.hostname)) return true;
  return DEV_TUNNEL_SUFFIXES.some((suffix) => parsedUrl.hostname.endsWith(suffix));
}