#!/usr/bin/env python3
"""
自动同步构建 Surge 全量去广告规则集 + All-in-One Surge 模块
上游来源（每日由 GitHub Actions 自动拉取最新）：
  1. fmz200/wool_scripts (Surge blockAds / blockHTTPDNS + Loon blockAds)
  2. bunizao/Mirrored (kelee.one 镜像：广告平台 / HTTPDNS / 可莉 / 闲鱼 / 淘宝 / 夸克 / B站)
  3. 本仓库自建模块/插件 (中国移动 v2 / 波点音乐 / YouTube 简中字幕 / 晓晓优选 / PingMe / 测速 V8)
  4. 晓晓优选实测补漏广告域名与兼容修复

输出文件：
  - surge-sync/loon-adblock-rules.list     （供 Surge [Rule] RULE-SET 每日自动拉取）
  - surge-sync/loon-all-in-one.sgmodule    （供 Surge 单模块一键安装并每日自动更新）
"""

from __future__ import annotations

import os
import re
import sys
import time
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT_DIR = ROOT / "surge-sync"
OUT_DIR.mkdir(parents=True, exist_ok=True)

HEADERS = {"User-Agent": "Mozilla/5.0 (SurgeAutoSync/1.0)"}

UPSTREAM_FMZ = {
    "fmz_surge_ads": "https://raw.githubusercontent.com/fmz200/wool_scripts/main/Surge/module/blockAds.module",
    "fmz_loon_ads": "https://raw.githubusercontent.com/fmz200/wool_scripts/main/Loon/plugin/blockAds.plugin",
    "fmz_surge_httpdns": "https://raw.githubusercontent.com/fmz200/wool_scripts/main/Surge/module/blockHTTPDNS.module",
}

UPSTREAM_KELEE = {
    "BlockAdvertisers": "https://raw.githubusercontent.com/bunizao/Mirrored/main/Chores/sgmodule/BlockAdvertisers.sgmodule",
    "Block_HTTPDNS": "https://raw.githubusercontent.com/bunizao/Mirrored/main/Chores/sgmodule/Block_HTTPDNS.sgmodule",
    "Remove_ads_by_keli": "https://raw.githubusercontent.com/bunizao/Mirrored/main/Chores/sgmodule/Remove_ads_by_keli.sgmodule",
    "FleaMarket_remove_ads": "https://raw.githubusercontent.com/bunizao/Mirrored/main/Chores/sgmodule/FleaMarket_remove_ads.sgmodule",
    "Taobao_remove_ads": "https://raw.githubusercontent.com/bunizao/Mirrored/main/Chores/sgmodule/Taobao_remove_ads.sgmodule",
    "QuarkBrowser_remove_ads": "https://raw.githubusercontent.com/bunizao/Mirrored/main/Chores/sgmodule/QuarkBrowser_remove_ads.sgmodule",
    "Bilibili_remove_ads": "https://raw.githubusercontent.com/bunizao/Mirrored/main/Chores/sgmodule/Bilibili_remove_ads.sgmodule",
}

# 晓晓优选等实测漏网广告 SDK 与通用 HTTPDNS 兜底拦截
EXTRA_REJECT_RULES = [
    "DOMAIN-SUFFIX,adgain.cn",
    "DOMAIN-SUFFIX,datads.cn",
    "DOMAIN-SUFFIX,xinyifm.cn",
    "DOMAIN-SUFFIX,guangtuikeji.com",
    "DOMAIN-SUFFIX,gepush.com",
    "DOMAIN-SUFFIX,e.qq.com",
    "DOMAIN-SUFFIX,gdt.qq.com",
    "DOMAIN-SUFFIX,kwad.com",
    "DOMAIN-SUFFIX,toblog.ctobsnssdk.com",
    "DOMAIN-SUFFIX,sigmob.com",
    "DOMAIN-SUFFIX,mintegral.net",
    "DOMAIN-SUFFIX,alimama.com",
    "DOMAIN-SUFFIX,tanx.com",
    "DOMAIN-SUFFIX,mmstat.com",
    "DOMAIN-SUFFIX,ads.vungle.com",
    "DOMAIN,sofire.baidu.com",
    # 通用 HTTPDNS 拦截兜底
    "USER-AGENT,httpdns*",
    "USER-AGENT,httpsdns*",
    "USER-AGENT,Httpdns*",
    "USER-AGENT,Httpsdns*",
    r"URL-REGEX,^http:\/\/((25[0-5]|2[0-4][0-9]|[01]?[0-9][0-9]?)\.){3}(25[0-5]|2[0-4][0-9]|[01]?[0-9][0-9]?)(?:\/v?[0-9]+)?\/(?:sign_)?(?:(?:d|ss)[46]?|resolve)\?",
    r"URL-REGEX,^http:\/\/\[[0-9a-fA-F:]+\](?:\/v?[0-9]+)?\/(?:sign_)?(?:(?:d|ss)[46]?|resolve)\?",
    r"URL-REGEX,^http:\/\/((25[0-5]|2[0-4][0-9]|[01]?[0-9][0-9]?)\.){3}(25[0-5]|2[0-4][0-9]|[01]?[0-9][0-9]?)\/v\d\/resolv\?",
    r"URL-REGEX,^http:\/\/((25[0-5]|2[0-4][0-9]|[01]?[0-9][0-9]?)\.){3}(25[0-5]|2[0-4][0-9]|[01]?[0-9][0-9]?):\d+\/httpdns\/",
    r"URL-REGEX,^http:\/\/\[[0-9a-fA-F:]+\]:\d+\/httpdns\/",
    r"URL-REGEX,^http:\/\/.+\/amdc\/mobileDispatch",
    r"URL-REGEX,^http:\/\/103\.44\.58\.64\/md\?",
    r"URL-REGEX,^http:\/\/103\.37\.155\.60\/fetch",
    r"URL-REGEX,^http:\/\/cdn\.wup\.huya\.com\/launch\/queryHttpDns",
    r"URL-REGEX,^http:\/\/xmc\.ximalaya\.com\/xmlymain-login-web\/login\/",
    r"URL-REGEX,^http:\/\/api\.weibo\.cn\/(?:\d+\/)?httpdns\/config",
    # 中国移动开屏直连 IP 与咪咕广告 SDK 兜底
    "IP-CIDR,120.240.95.37/32,no-resolve",
    "DOMAIN-SUFFIX,ggc.miguvideo.com",
    "AND,((DOMAIN-KEYWORD,ggx),(DOMAIN-SUFFIX,miguvideo.com))",
]

# 必须保留在 MITM 排除列表的酷我/波点音频 CDN
MITM_EXCLUSIONS = [
    "-*.sycdn.kuwo.cn",
    "-*imgcdn.kuwo.cn",
    "-*cdn.kuwo.cn",
]

# Sub-Store / Script-Hub 留在 Surge.conf 本地常驻，不放入去广告模块
MITM_SKIP_HOSTS = {
    "sub.store",
    "script.hub",
    "*.script.hub",
    "raw.githubusercontent.com",
}

VALID_RULE_TYPES = {
    "DOMAIN",
    "DOMAIN-SUFFIX",
    "DOMAIN-KEYWORD",
    "IP-CIDR",
    "IP-CIDR6",
    "IP-ASN",
    "USER-AGENT",
    "URL-REGEX",
    "DEST-PORT",
    "AND",
    "OR",
    "NOT",
}


def _to_jsdelivr_url(url: str) -> str | None:
    m = re.match(
        r"^https://raw\.githubusercontent\.com/([^/]+)/([^/]+)/([^/]+)/(.+)$",
        url,
    )
    if m:
        owner, repo, branch, path = m.groups()
        return f"https://cdn.jsdelivr.net/gh/{owner}/{repo}@{branch}/{path}"
    return None


def fetch_text(url: str, retries: int = 5) -> str:
    candidates = [url]
    jsd = _to_jsdelivr_url(url)
    if jsd:
        candidates.append(jsd)
    last_err: Exception | None = None
    for attempt in range(retries):
        for target in candidates:
            try:
                req = urllib.request.Request(target, headers=HEADERS)
                with urllib.request.urlopen(req, timeout=30) as resp:
                    return resp.read().decode("utf-8", errors="replace")
            except Exception as exc:
                last_err = exc
        if attempt < retries - 1:
            time.sleep(min(2 * (attempt + 1), 10))
    raise RuntimeError(f"Failed to fetch {url}: {last_err}")


def read_local_or_raw(rel_path: str) -> str:
    p = ROOT / rel_path
    if p.exists():
        return p.read_text(encoding="utf-8")
    return fetch_text(f"https://raw.githubusercontent.com/hb1314bye-afk/gate/main/{rel_path}")


def parse_arguments_header(text: str) -> dict[str, str]:
    """解析 Surge #!arguments=key:val,key2:"val2" 默认值。"""
    args: dict[str, str] = {}
    for line in text.splitlines()[:30]:
        if not line.startswith("#!arguments="):
            continue
        raw = line[len("#!arguments="):].strip()
        # 逐个解析 key:value（支持双引号包裹逗号）
        i, n = 0, len(raw)
        while i < n:
            while i < n and raw[i] in " ,":
                i += 1
            if i >= n:
                break
            colon = raw.find(":", i)
            if colon == -1:
                break
            key = raw[i:colon].strip()
            j = colon + 1
            while j < n and raw[j] == " ":
                j += 1
            if j < n and raw[j] == '"':
                j += 1
                start = j
                buf = []
                while j < n:
                    if raw[j] == "\\" and j + 1 < n:
                        buf.append(raw[j + 1])
                        j += 2
                    elif raw[j] == '"':
                        j += 1
                        break
                    else:
                        buf.append(raw[j])
                        j += 1
                val = "".join(buf)
                i = j
            else:
                comma = raw.find(",", j)
                if comma == -1:
                    val = raw[j:].strip()
                    i = n
                else:
                    val = raw[j:comma].strip()
                    i = comma + 1
            if key:
                args[key] = val
    return args


def resolve_templates(text: str, overrides: dict[str, str] | None = None) -> str:
    args = parse_arguments_header(text)
    if overrides:
        args.update(overrides)
    for k, v in args.items():
        text = text.replace("{{{" + k + "}}}", v)
    # 兜底清理任何未知模板占位符（防止 Surge 解析报错）
    remaining = set(re.findall(r"\{\{\{([^}]+)\}\}\}", text))
    for k in remaining:
        text = text.replace("{{{" + k + "}}}", "")
    return text


def parse_sections(text: str) -> dict[str, list[str]]:
    secs: dict[str, list[str]] = {}
    cur: str | None = None
    for line in text.splitlines():
        ls = line.strip()
        m = re.match(r"^\[([^\]]+)\]$", ls)
        if m:
            cur = m.group(1).strip()
            secs.setdefault(cur, [])
        elif cur is not None:
            if ls and not ls.startswith("#") and not ls.startswith(";"):
                secs[cur].append(ls)
    return secs


def norm_rule(rule: str) -> str:
    return re.sub(r",\s+", ",", rule.strip()).lower()


def extract_reject_rule(line: str) -> str | None:
    """提取 REJECT* 规则并剥离策略列，输出纯 Surge RULE-SET 行。"""
    cleaned = re.sub(r"\s+#.*$", "", line.strip())
    m = re.match(
        r"^(.+?),\s*REJECT(?:-[A-Z0-9_-]+)?(?:\s*,\s*(?:no-resolve|pre-matching|extended-matching))*\s*$",
        cleaned,
        re.I,
    )
    if not m:
        return None
    body = m.group(1).strip()
    opt = cleaned[m.end(1):].lower()
    if "," not in body:
        return None
    rtype, key = body.split(",", 1)
    rtype = rtype.strip().upper()
    key = key.strip()
    if rtype not in VALID_RULE_TYPES:
        return None
    if rtype == "URL-REGEX" and "," in key:
        return None
    if rtype in ("IP-CIDR", "IP-CIDR6", "IP-ASN"):
        if "no-resolve" not in key.lower():
            return f"{rtype},{key},no-resolve"
        return f"{rtype},{key}"
    if "no-resolve" in opt and "no-resolve" not in body.lower():
        return f"{rtype},{key},no-resolve"
    return f"{rtype},{key}"


def extract_pattern(line: str) -> str:
    m = re.search(r"pattern=([^,]+)", line)
    if m:
        return m.group(1).strip()
    parts = line.split(" ", 2)
    if line.startswith("http-"):
        return parts[1].strip() if len(parts) > 1 else line
    return parts[0].strip()


def collapse_quark_body_rewrites(lines: list[str]) -> list[str]:
    by_url: dict[str, list[str]] = {}
    other: list[str] = []
    for line in lines:
        m = re.match(r"^http-response-jq\s+(\S+)\s+'delpaths\(\[(.+)\]\)'$", line)
        if m:
            by_url.setdefault(m.group(1), []).append(m.group(2))
        else:
            other.append(line)
    out: list[str] = []
    for url_re, paths in by_url.items():
        # 按每组最多 250 条 path 合并，避免单条 jq 过长
        for i in range(0, len(paths), 250):
            chunk = paths[i : i + 250]
            out.append(f"http-response-jq {url_re} 'delpaths([{','.join(chunk)}])'")
    out.extend(other)
    return out


def is_safe_body_rewrite(line: str) -> bool:
    # 过滤已知会破坏 Surge 解析器的畸形行（例如 crunchyroll 未转义引号）
    if "crunchyroll" in line and 'offset_ms":' in line:
        return False
    # 非 jq 的 http-response / http-request 至少要有 4 段（type url pattern replacement）
    if line.startswith(("http-response ", "http-request ")) and not line.startswith(("http-response-jq ", "http-request-jq ")):
        if len(line.split()) < 4:
            return False
    return True


def extract_mitm_hosts(mitm_lines: list[str]) -> list[str]:
    out: list[str] = []
    for line in mitm_lines:
        if line.lower().startswith("hostname"):
            val = line.split("=", 1)[1].replace("%APPEND%", "").replace("%INSERT%", "")
            for h in val.split(","):
                hs = h.strip()
                if hs:
                    out.append(hs)
    return out


def main() -> None:
    print("Fetching upstream fmz200 & kelee.one (bunizao/Mirrored) sources...")
    fmz_texts = {k: fetch_text(u) for k, u in UPSTREAM_FMZ.items()}
    kelee_texts = {k: fetch_text(u) for k, u in UPSTREAM_KELEE.items()}

    # 1. 解析模板参数（特别保证 fmz200 的 Maasea YouTube captionLang=off，避免与自建 YouTube 简中字幕冲突）
    fmz_surge_ads = resolve_templates(
        fmz_texts["fmz_surge_ads"],
        overrides={"captionLang": "off"},
    )
    # 若 fmz200 在 YouTube argument 里直接写死了 zh-Hans，也兜底改回 off
    fmz_surge_ads = re.sub(r'"captionLang"\s*:\s*"[^"]+"', '"captionLang":"off"', fmz_surge_ads)

    kelee_resolved: dict[str, str] = {}
    for k, txt in kelee_texts.items():
        if k == "Bilibili_remove_ads":
            kelee_resolved[k] = resolve_templates(
                txt,
                overrides={
                    "sponsorBlock": "#",
                    "optimizeRequest": "",
                    "displayUpList": "show",
                    "purifyComment": "true",
                    "logLevel": "off",
                },
            )
        else:
            kelee_resolved[k] = resolve_templates(txt)

    fmz_ads_secs = parse_sections(fmz_surge_ads)
    fmz_loon_secs = parse_sections(fmz_texts["fmz_loon_ads"])
    fmz_httpdns_secs = parse_sections(fmz_texts["fmz_surge_httpdns"])
    kelee_secs = {k: parse_sections(v) for k, v in kelee_resolved.items()}

    # 2. 构建 surge-sync/loon-adblock-rules.list
    seen_rules: set[str] = set()
    rules_out: list[str] = [
        "# Auto-generated by surge-sync/build_surge_sync.py",
        "# Sources: fmz200 (blockAds + blockHTTPDNS) + kelee.one (BlockAdvertisers / Block_HTTPDNS / Remove_ads_by_keli / Taobao / Bilibili) + custom safeguards",
    ]

    def add_rule(r: str) -> bool:
        nr = norm_rule(r)
        nr_nono = re.sub(r",no-resolve$", "", nr)
        if nr in seen_rules or nr_nono in seen_rules or (nr_nono + ",no-resolve") in seen_rules:
            return False
        seen_rules.add(nr)
        rules_out.append(r)
        return True

    # 2a. 晓晓优选实测补漏与移动兜底置顶
    rules_out.append("# === 自定义补漏广告 SDK 与中国移动咪咕兜底 ===")
    for r in EXTRA_REJECT_RULES:
        add_rule(r)

    # 2b. fmz200 Surge blockAds + blockHTTPDNS + Loon blockAds
    rules_out.append("# === fmz200 去广告与 HTTPDNS ===")
    for src_lines in (
        fmz_ads_secs.get("Rule", []),
        fmz_httpdns_secs.get("Rule", []),
        fmz_loon_secs.get("Rule", []),
    ):
        for raw_r in src_lines:
            parsed = extract_reject_rule(raw_r)
            if parsed:
                add_rule(parsed)

    # 2c. kelee.one 全量插件拦截规则
    rules_out.append("# === kelee.one (广告平台 / HTTPDNS / 可莉 / 淘宝 / 哔哩哔哩) ===")
    for kname in (
        "BlockAdvertisers",
        "Block_HTTPDNS",
        "Remove_ads_by_keli",
        "Taobao_remove_ads",
        "Bilibili_remove_ads",
    ):
        for raw_r in kelee_secs[kname].get("Rule", []):
            parsed = extract_reject_rule(raw_r)
            if parsed:
                add_rule(parsed)

    rule_total = sum(1 for x in rules_out if not x.startswith("#"))

    # 3. 构建 surge-sync/loon-all-in-one.sgmodule 各配置段
    hr_out: list[str] = []
    ur_out: list[str] = []
    br_out: list[str] = []
    ml_out: list[str] = []
    sc_out: list[str] = []
    panel_out: list[str] = []
    mitm_hosts: list[str] = []

    seen_hr_pats: set[str] = set()
    seen_ur: set[str] = set()
    seen_br: set[str] = set()
    seen_ml_pats: set[str] = set()
    seen_sc_pats: set[str] = set()
    seen_sc_names: set[str] = set()
    seen_panels: set[str] = set()
    seen_mitm: set[str] = set()

    def add_hr(line: str) -> None:
        p = extract_pattern(line)
        if p not in seen_hr_pats:
            seen_hr_pats.add(p)
            hr_out.append(line)

    def add_ur(line: str) -> None:
        if line not in seen_ur:
            seen_ur.add(line)
            ur_out.append(line)

    def add_br(line: str) -> None:
        if not is_safe_body_rewrite(line):
            return
        if line not in seen_br:
            seen_br.add(line)
            br_out.append(line)

    def add_ml(line: str, allow_start_init: bool = False) -> None:
        if (not allow_start_init) and "startInit" in line:
            return
        p = extract_pattern(line)
        if p not in seen_ml_pats:
            seen_ml_pats.add(p)
            ml_out.append(line)

    def add_script(line: str, tag: str = "ext") -> None:
        if "=" not in line:
            return
        sname, rest = line.split("=", 1)
        sname = sname.strip()
        rest = rest.strip()
        # 仅对 http-request / http-response 按 pattern 去重；cron / generic 按名称去重
        if "pattern=" in rest:
            p = extract_pattern(rest)
            if p in seen_sc_pats:
                return
            seen_sc_pats.add(p)
        base = sname
        idx = 1
        while sname in seen_sc_names:
            sname = f"{base}_{tag}_{idx}"
            idx += 1
        seen_sc_names.add(sname)
        sc_out.append(f"{sname} = {rest}")

    def add_panel(line: str) -> None:
        if "=" not in line:
            return
        pname = line.split("=", 1)[0].strip()
        if pname not in seen_panels:
            seen_panels.add(pname)
            panel_out.append(line)

    def add_mitm(host: str) -> None:
        h = host.strip()
        if not h or h in MITM_SKIP_HOSTS or h.startswith("-"):
            return
        # 若在排除清单对应的正匹配里也不重复冲突，保留正常域名
        if h not in seen_mitm:
            seen_mitm.add(h)
            mitm_hosts.append(h)

    # 3a. 优先合入自建专属增强与去广告（确保优先匹配不被上游低配规则覆盖）
    # 中国移动 12.x 去广告净化 v2
    add_ml(r'^https?:\/\/(?:ggc|ggx\d*)\.miguvideo\.com\/ data-type=text data="{}" status-code=200 header="Content-Type: application/json"')
    add_ml(r'^https?:\/\/(?:client\.app\.coc|clientaccess|app)\.10086\.cn\/biz-orange\/DN\/(?:explorePage\/getAdverList|emotionMarket)(?:\?.*)?$ data-type=text data="{}" status-code=200 header="Content-Type: application/json"')
    add_ml(r'^https?:\/\/(?:client\.app\.coc|clientaccess)\.10086\.cn\/biz-orange\/(?:DN\/(?:toast\/getToastRule|detainment\/august\/getPages|mZonePage\/isShowAndWindowInfo)|DH\/toast\/august\/(?:getToast|getPages)|DA\/liveSuspension\/getPageCode)(?:\?.*)?$ data-type=text data="{}" status-code=200 header="Content-Type: application/json"')
    add_br(r"""http-response-jq ^https:\/\/touch\.10086\.cn\/i\/v1\/pay\/popWindowQry\/[^?]+(?:\?.*)?$ '.data = null'""")
    add_br(r"""http-response-jq ^https:\/\/ad\.mcloud\.139\.com\/advertapi\/adv-filter\/adv-filter\/AdInfoFilter\/getAdInfos(?:\?.*)?$ 'if (.body? | type) == "array" then .body = [] else . end'""")
    add_script(
        r'中国移动广告净化 = type=http-response,pattern=^https:\/\/(?:client\.app\.coc|apm\.app\.coc|clientaccess)\.10086\.cn\/biz-orange\/DN\/(?:init\/startInit|multipleInterfaces\/aggregationData|homepagePopup\/getSortInfo|dropsAdverService\/getDropsAdverNew|mypage\/getMyPageWaterFall|myPageNew\/getMyPageNew|titleBar\/getMetaverse)(?:\?.*)?$,requires-body=1,max-size=524288,timeout=20,script-path=https://raw.githubusercontent.com/hb1314bye-afk/gate/main/loon-plugins/chinamobile-adblock.js?v=2,script-update-interval=86400',
        "cmcc",
    )
    for h in (
        "client.app.coc.10086.cn",
        "clientaccess.10086.cn",
        "apm.app.coc.10086.cn",
        "app.10086.cn",
        "touch.10086.cn",
        "ad.mcloud.139.com",
        "ggc.miguvideo.com",
        "ggx*.miguvideo.com",
    ):
        add_mitm(h)

    # 波点音乐 / YouTube Google 简中字幕 / PingMe / 测速 V8（直接读取本仓库 .sgmodule，修改即自动同步）
    for rel_mod, tag in (
        ("surge-modules/bdyybata1.sgmodule", "bodian"),
        ("surge-modules/youtube-zh-google.sgmodule", "ytzh"),
        ("surge-modules/pingme.sgmodule", "pingme"),
        ("surge-modules/speedtest.sgmodule", "speedtest"),
    ):
        msecs = parse_sections(read_local_or_raw(rel_mod))
        for l in msecs.get("Header Rewrite", []):
            add_hr(l)
        for l in msecs.get("URL Rewrite", []):
            add_ur(l)
        for l in msecs.get("Body Rewrite", []):
            add_br(l)
        for l in msecs.get("Map Local", []):
            add_ml(l)
        for l in msecs.get("Script", []):
            add_script(l, tag)
        for l in msecs.get("Panel", []):
            add_panel(l)
        for h in extract_mitm_hosts(msecs.get("MITM", [])):
            add_mitm(h)

    # 补充波点音乐 & YouTube TV 额外 MITM 主机名
    for h in (
        "tv.youtube.com",
        "*.kuwo.*",
        "bd-api.kuwo.com",
        "h5s.kuwo.cn",
        "39.156.123.46:443",
        "39.156.12*.*:443",
        "39.156.121.20:443",
        "39.156.121.21:443",
        "39.156.121.65:443",
        "39.156.121.*:443",
        "39.156.121.60:80",
        "111.30.171.170:443",
        "101.42.133.54:443",
        "bd-api.kuwo.cn:443",
        "ab-bodian.kuwo.cn:443",
    ):
        add_mitm(h)

    # 晓晓优选每日任务 + 手动面板 + iQIYI
    add_script(
        r'晓晓优选抓token = type=http-response, pattern=^https:\/\/xxyx-client-api\.xiaoxiaoyouxuan\.com\/my, script-path=https://raw.githubusercontent.com/fmz200/wool_scripts/main/Scripts/cookie/get_cookie.js, requires-body=true, timeout=60',
        "xxyx",
    )
    add_script(
        r'晓晓优选每日任务 = type=cron, cronexp="16 7 * * *", script-path=https://raw.githubusercontent.com/fmz200/wool_scripts/main/Scripts/xxyx/xxyx_signin.js, timeout=300, wake-system=1',
        "xxyx",
    )
    add_script(
        r'晓晓优选面板 = type=generic, script-path=https://gist.githubusercontent.com/hb1314bye-afk/00c9b5a3318de94d3e0c3444c9011cd0/raw/xxyx-panel.js, timeout=300',
        "xxyx",
    )
    add_panel(
        r'晓晓优选手动任务 = script-name=晓晓优选面板, update-interval=86400, title="晓晓优选每日任务", content="点右侧刷新按钮立即执行签到、分享、观看任务；每天 07:16 也会自动跑", icon=checkmark.seal.fill, icon-color=#34C759'
    )
    add_mitm("xxyx-client-api.xiaoxiaoyouxuan.com")
    add_script(
        r'iQIYI.js = script-path=https://raw.githubusercontent.com/NobyDa/Script/master/iQIYI-DailyBonus/iQIYI.js,type=http-request,pattern=https?:\/\/.*\.iqiyi\.com\/.*authcookie=',
        "iqiyi",
    )

    # 3b. 合入 fmz200 blockAds.module + blockHTTPDNS.module
    for l in fmz_ads_secs.get("Header Rewrite", []):
        add_hr(l)
    for l in fmz_ads_secs.get("URL Rewrite", []):
        add_ur(l)
    for l in fmz_ads_secs.get("Body Rewrite", []):
        add_br(l)
    for l in fmz_ads_secs.get("Map Local", []):
        add_ml(l)
    for l in fmz_ads_secs.get("Script", []):
        add_script(l, "fmz")
    for h in extract_mitm_hosts(fmz_ads_secs.get("MITM", [])) + extract_mitm_hosts(fmz_httpdns_secs.get("MITM", [])):
        add_mitm(h)
    add_mitm("www.bilibili.com")

    # 3c. 合入 kelee.one 全量去广告模块
    for kname in (
        "BlockAdvertisers",
        "Block_HTTPDNS",
        "Remove_ads_by_keli",
        "FleaMarket_remove_ads",
        "Taobao_remove_ads",
        "QuarkBrowser_remove_ads",
        "Bilibili_remove_ads",
    ):
        secs = kelee_secs[kname]
        for l in secs.get("Header Rewrite", []):
            add_hr(l)
        for l in secs.get("URL Rewrite", []):
            add_ur(l)
        br_lines = secs.get("Body Rewrite", [])
        if kname == "QuarkBrowser_remove_ads":
            br_lines = collapse_quark_body_rewrites(br_lines)
        for l in br_lines:
            add_br(l)
        for l in secs.get("Map Local", []):
            add_ml(l)
        for l in secs.get("Script", []):
            add_script(l, kname[:6])
        for h in extract_mitm_hosts(secs.get("MITM", [])):
            add_mitm(h)

    # MITM 尾部固定附带音频 CDN 排除项
    final_mitm_list = mitm_hosts + MITM_EXCLUSIONS

    # 4. 组装 .sgmodule 文件（无 [Rule] 段，保证不抢占 Surge.conf 的 Tailscale/抖音/白名单规则优先级；无 Sub-Store）
    sgmodule_parts = [
        "#!name=Loon 全量去广告与增强同步 · Auto",
        f"#!desc=每日自动合并 fmz200 + kelee.one（广告平台/HTTPDNS/可莉/闲鱼/淘宝/夸克/B站）+ 自建（中国移动v2/波点音乐/YouTube简中字幕/晓晓优选/PingMe/测速V8）。当前含 URL重写 {len(ur_out)} / Body重写 {len(br_out)} / MapLocal {len(ml_out)} / 脚本 {len(sc_out)} / MITM {len(final_mitm_list)}；去广告域名拦截由 RULE-SET ({rule_total} 条) 协同生效。",
        "#!category=去广告",
        "#!system=ios",
        "",
        "[Header Rewrite]",
        *hr_out,
        "",
        "[URL Rewrite]",
        *ur_out,
        "",
        "[Body Rewrite]",
        *br_out,
        "",
        "[Map Local]",
        *ml_out,
        "",
        "[Script]",
        *sc_out,
        "",
        "[Panel]",
        *panel_out,
        "",
        "[MITM]",
        "hostname = %APPEND% " + ", ".join(final_mitm_list),
        "",
    ]
    sgmodule_text = "\n".join(sgmodule_parts)
    adlist_text = "\n".join(rules_out) + "\n"

    # 5. 严格门控校验（防止上游异常导致写出残缺模块破坏 Surge）
    assert rule_total >= 3000, f"Rule count too low: {rule_total}"
    assert len(ur_out) >= 450, f"URL Rewrite count too low: {len(ur_out)}"
    assert len(br_out) >= 100, f"Body Rewrite count too low: {len(br_out)}"
    assert len(ml_out) >= 850, f"Map Local count too low: {len(ml_out)}"
    assert len(sc_out) >= 145, f"Script count too low: {len(sc_out)}"
    assert len(final_mitm_list) >= 950, f"MITM count too low: {len(final_mitm_list)}"
    assert "{{{" not in sgmodule_text, "Unresolved {{{template}}} found in sgmodule!"
    assert len(seen_sc_names) == len(sc_out), "Duplicate script names detected!"

    (OUT_DIR / "loon-adblock-rules.list").write_text(adlist_text, encoding="utf-8")
    (OUT_DIR / "loon-all-in-one.sgmodule").write_text(sgmodule_text, encoding="utf-8")

    print(
        f"BUILD SUCCESS:\n"
        f"  loon-adblock-rules.list : {rule_total} rules ({len(adlist_text)} B)\n"
        f"  loon-all-in-one.sgmodule: HR={len(hr_out)}, UR={len(ur_out)}, BR={len(br_out)}, "
        f"ML={len(ml_out)}, SC={len(sc_out)}, Panel={len(panel_out)}, MITM={len(final_mitm_list)} ({len(sgmodule_text)} B)"
    )


if __name__ == "__main__":
    main()
