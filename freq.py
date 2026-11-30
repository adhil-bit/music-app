import json, re
from collections import Counter, defaultdict

st = json.load(open('stations.json'))

DEC    = re.compile(r'(?<![\d.])(\d{2,3}[.,]\d)\s*(?:mhz|fm)?(?![\d])', re.I)
INT_FM = re.compile(r'(?<![\d.])(\d{2,3})\s*(?:mhz|fm)\b(?![\d])', re.I)
FM_PRE = re.compile(r'\bfm\s*(\d{2,3}(?:[.,]\d)?)(?![\d])', re.I)
AM_RE  = re.compile(r'(?<![\d.])(\d{3,4})\s*(?:khz|am)\b(?![\d])', re.I)

# Standard national frequency of a commercial network, used only when the
# station's own name carries no dial number.
BRAND_FREQ = {
 'Radio Mirchi':'98.3','Red FM':'93.5','Radio City':'91.1','Big FM':'92.7','Fever FM':'104',
 'Ishq FM':'104.8','Radio Nasha':'107.2','Radio One':'94.3','Radio Indigo':'91.9','MY FM':'94.3',
 'Radio Mango':'91.9','Club FM':'94.3','Suryan FM':'93.5','Hello FM':'106.4','Radio Choklate':'104',
 'Radio Misty':'94.3','Friends FM':'91.9','Aamar FM':'106.2','Radio Dhamaal':'106.4','Radio Tadka':'95',
}
# Flagship All India Radio channels whose dial frequency is well established.
AIR_FREQ = [
 (r'rainbow.*delhi|delhi.*rainbow',        '102.6','FM'),
 (r'rainbow.*mumbai|mumbai.*rainbow',      '107.1','FM'),
 (r'rainbow.*chennai|chennai.*rainbow',    '101.4','FM'),
 (r'rainbow.*kolkata|kolkata.*rainbow',    '107.0','FM'),
 (r'rainbow.*bengaluru|rainbow.*bangalore','101.3','FM'),
 (r'rainbow.*hyderabad|hyderabad.*rainbow','101.9','FM'),
 (r'(fm )?gold.*delhi|delhi.*(fm )?gold',  '106.4','FM'),
 (r'(fm )?gold.*mumbai|mumbai.*(fm )?gold','100.7','FM'),
 (r'(fm )?gold.*chennai|chennai.*(fm )?gold','100.5','FM'),
 (r'vividh.*mumbai|mumbai.*vividh',        '1188','AM'),
]

def find(text):
    for m in FM_PRE.finditer(text):
        v = float(m.group(1).replace(',', '.'))
        if 87.5 <= v <= 108: return f'{v:g}', 'FM'
    for m in DEC.finditer(text):
        v = float(m.group(1).replace(',', '.'))
        if 87.5 <= v <= 108: return f'{v:g}', 'FM'
    for m in INT_FM.finditer(text):
        v = float(m.group(1))
        if 88 <= v <= 108: return f'{v:g}', 'FM'
    for m in AM_RE.finditer(text):
        v = int(m.group(1))
        if 531 <= v <= 1700: return str(v), 'AM'
    return '', ''

src_count = Counter()
for s in st:
    f, b, src = '', '', 'none'
    f, b = find(s['name'])
    if f: src = 'dial in name'
    if not f:
        f, b = find(' '.join(s['tags']))
        if f: src = 'dial in tags'
    if not f:
        low = s['name'].lower()
        for pat, fr, bd in AIR_FREQ:
            if re.search(pat, low):
                f, b, src = fr, bd, 'AIR flagship'; break
    if not f and s.get('brand') in BRAND_FREQ:
        f, b, src = BRAND_FREQ[s['brand']], 'FM', 'network standard'
    s['freq'], s['band'] = f, (b if f else 'Web')
    if f: s['freqSrc'] = src
    src_count[src] += 1

print('frequency source:', src_count.most_common())
print('bands:', Counter(s['band'] for s in st).most_common())
onair = [s for s in st if s['band'] in ('FM','AM')]
print('\non-air channels with a dial frequency:', len(onair))
by = defaultdict(list)
for s in onair:
    for l in (s['langs'] or ['Other']): by[l].append(s)
for l, v in sorted(by.items(), key=lambda kv: -len(kv[1])):
    print(f"  {l:11} {len(v):3}  " + ', '.join(f"{x['freq']}{x['band']} {x['name'][:24]}" for x in sorted(v, key=lambda x: x['rank'])[:3]))
json.dump(st, open('stations.json','w'), ensure_ascii=False, separators=(',',':'))
open('stations.js','w').write('window.STATIONS=' + json.dumps(st, ensure_ascii=False, separators=(',',':')) + ';')
print('\nwrote stations.json + stations.js')
