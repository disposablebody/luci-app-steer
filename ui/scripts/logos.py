#!/usr/bin/env python3
"""Пересобрать src/logos.ts из пакета simple-icons (CC0).
   npm pack simple-icons@16.39.0 && tar xzf simple-icons-*.tgz && python3 -I scripts/logos.py package src/logos.ts
   Метки — из BRANDS в src/model.ts; новый бренд: добавить сюда и туда."""
import json, re, sys
M = {'YT': 'youtube', 'DC': 'discord', 'TG': 'telegram', 'M': 'meta', 'WA': 'whatsapp', 'IG': 'instagram', 'FB': 'facebook', 'X': 'x',
     'TT': 'tiktok', 'GP': 'google play', 'GA': 'google gemini', 'CL': 'claude', 'GH': 'github', 'GM': 'google meet', 'G': 'google',
     'RB': 'roblox', 'SP': 'spotify', 'TW': 'twitch', 'NF': 'netflix', 'ST': 'steam', 'CF': 'cloudflare', 'HZ': 'hetzner', 'OV': 'ovh',
     'DO': 'digitalocean', 'AP': 'apple', 'EG': 'epic games', 'PS': 'playstation', 'BZ': 'battle.net', 'RG': 'riot games', 'UB': 'ubisoft',
     'EA': 'ea', 'VR': 'vrchat', 'BG': 'bungie', 'R*': 'rockstar games', 'AC': 'activision', 'PH': 'photon'}
base, dst = sys.argv[1].rstrip('/') + '/', sys.argv[2]
d = json.load(open(base + 'data/simple-icons.json')); d = d.get('icons', d) if isinstance(d, dict) else d
t = {x['title'].lower(): x for x in d}
def slug(title):
    x = t[title]
    return x.get('slug') or re.sub(r'[^a-z0-9]', '', title.lower().replace('+', 'plus').replace('.', 'dot').replace('&', 'and'))
rows = [f"  {json.dumps(k, ensure_ascii=False)}: {json.dumps(re.search(r'<path d=\"([^\"]+)\"', open(base + 'icons/' + slug(v) + '.svg').read()).group(1))}," for k, v in M.items()]
open(dst, 'w').write("""/* Логотипы сервисов: Simple Icons 16.39.0 (https://simpleicons.org), лицензия CC0-1.0 — только пути 24×24.
   Ключ — метка бренда из BRANDS (model.ts). Товарные знаки принадлежат владельцам; здесь — только чтобы узнать сервис.
   Обновить: scripts/logos.py. */
export const LOGOS: Record<string, string> = {
""" + "\n".join(rows) + "\n}\n")
