"""Parser de User-Agent, origens de tráfego (referrer/UTM) e termos de busca."""

from __future__ import annotations

from typing import Tuple
from urllib.parse import parse_qs, urlparse

SEARCH_ENGINES = {
    "google.": "Google",
    "bing.com": "Bing",
    "duckduckgo.com": "DuckDuckGo",
    "yahoo.": "Yahoo",
    "yandex.": "Yandex",
    "ecosia.org": "Ecosia",
    "brave.com": "Brave Search",
    "baidu.com": "Baidu",
}

SOCIAL_NETWORKS = {
    "instagram.com": "Instagram",
    "l.instagram.com": "Instagram",
    "facebook.com": "Facebook",
    "l.facebook.com": "Facebook",
    "m.facebook.com": "Facebook",
    "t.co": "X (Twitter)",
    "twitter.com": "X (Twitter)",
    "x.com": "X (Twitter)",
    "youtube.com": "YouTube",
    "youtu.be": "YouTube",
    "tiktok.com": "TikTok",
    "linkedin.com": "LinkedIn",
    "pinterest.": "Pinterest",
    "reddit.com": "Reddit",
    "whatsapp.com": "WhatsApp",
    "t.me": "Telegram",
}

SEARCH_QUERY_PARAMS = ("q", "s", "search", "query", "keyword", "term", "p", "busca")


def parse_user_agent(ua: str) -> Tuple[str, str, str]:
    """Retorna (device_type, browser, os)."""
    ua_l = (ua or "").lower()

    # Dispositivo
    if any(k in ua_l for k in ("ipad", "tablet", "playbook", "silk")):
        device = "Tablet"
    elif any(k in ua_l for k in ("mobile", "iphone", "android", "windows phone")):
        device = "Mobile"
    else:
        device = "Desktop"

    # Navegador
    if "edg/" in ua_l or "edge/" in ua_l:
        browser = "Edge"
    elif "opr/" in ua_l or "opera" in ua_l:
        browser = "Opera"
    elif "firefox/" in ua_l or "fxios" in ua_l:
        browser = "Firefox"
    elif "chrome/" in ua_l or "crios" in ua_l:
        browser = "Chrome"
    elif "safari/" in ua_l:
        browser = "Safari"
    else:
        browser = "Outro"

    # Sistema Operacional
    if "windows" in ua_l:
        os_name = "Windows"
    elif "android" in ua_l:
        os_name = "Android"
    elif "iphone" in ua_l or "ipad" in ua_l or "ios" in ua_l:
        os_name = "iOS"
    elif "mac os" in ua_l or "macintosh" in ua_l:
        os_name = "macOS"
    elif "linux" in ua_l:
        os_name = "Linux"
    else:
        os_name = "Outro"

    return device, browser, os_name


def parse_source_and_search(
    page_url: str, referrer: str, site_domain: str
) -> Tuple[str, str, str]:
    """
    Retorna (source_name, source_category, search_query).
    source_category: 'search' | 'social' | 'direct' | 'referral' | 'campaign'
    """
    search_query = ""
    utm_source = ""

    # 1. Extrai parâmetros da própria URL visitada (busca interna ou UTM)
    if page_url:
        parsed_page = urlparse(page_url)
        q_params = parse_qs(parsed_page.query)
        for key in SEARCH_QUERY_PARAMS:
            if key in q_params and q_params[key][0].strip():
                search_query = q_params[key][0].strip()[:120]
                break
        if "utm_source" in q_params and q_params["utm_source"][0].strip():
            utm_source = q_params["utm_source"][0].strip()[:60]

    # 2. Analisa o referrer
    ref_clean = (referrer or "").strip()
    if ref_clean:
        parsed_ref = urlparse(ref_clean)
        ref_host = (parsed_ref.netloc or "").lower()
        if ref_host.startswith("www."):
            ref_host = ref_host[4:]

        # Extrai termo de busca do referrer se existir (Bing, DuckDuckGo, Yahoo, etc.)
        if not search_query and parsed_ref.query:
            ref_params = parse_qs(parsed_ref.query)
            for key in SEARCH_QUERY_PARAMS:
                if key in ref_params and ref_params[key][0].strip():
                    search_query = ref_params[key][0].strip()[:120]
                    break

        # Ignora auto-referência do próprio site
        if ref_host and ref_host != site_domain and not ref_host.endswith("." + site_domain):
            for pattern, name in SEARCH_ENGINES.items():
                if pattern in ref_host:
                    return (name, "search", search_query)

            for pattern, name in SOCIAL_NETWORKS.items():
                if pattern in ref_host:
                    return (name, "social", search_query)

            return (ref_host, "referral", search_query)

    # 3. Se veio com UTM sem referrer externo
    if utm_source:
        low = utm_source.lower()
        if low in ("google", "bing", "seo", "organic"):
            return (utm_source.capitalize(), "search", search_query)
        if low in ("instagram", "facebook", "tiktok", "youtube", "whatsapp", "twitter"):
            return (utm_source.capitalize(), "social", search_query)
        return (utm_source.capitalize(), "campaign", search_query)

    return ("Direto", "direct", search_query)
