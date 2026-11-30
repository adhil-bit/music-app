import json, glob, re, os, unicodedata
from collections import Counter, defaultdict

files = sorted(glob.glob('data/in_*.json')) + sorted(glob.glob('data/lang_*.json')) + sorted(glob.glob('data/tag_*.json'))
raw = []
for f in files:
    try: raw += json.load(open(f))
    except Exception as e: print('skip', f, e)
print('raw records:', len(raw))

LANG_MAP = {
 'hindi':'Hindi','hi':'Hindi','tamil':'Tamil','ta':'Tamil','malayalam':'Malayalam','ml':'Malayalam',
 'telugu':'Telugu','te':'Telugu','kannada':'Kannada','kn':'Kannada','punjabi':'Punjabi','pa':'Punjabi',
 'marathi':'Marathi','mr':'Marathi','bengali':'Bengali','bangla':'Bengali','bn':'Bengali',
 'gujarati':'Gujarati','gu':'Gujarati','odia':'Odia','oriya':'Odia','or':'Odia',
 'bhojpuri':'Bhojpuri','assamese':'Assamese','as':'Assamese','urdu':'Urdu','ur':'Urdu',
 'sanskrit':'Sanskrit','konkani':'Konkani','tulu':'Tulu','rajasthani':'Rajasthani',
 'haryanvi':'Haryanvi','nepali':'Nepali','english':'English','en':'English',
 'kashmiri':'Kashmiri','sindhi':'Sindhi','manipuri':'Manipuri','santali':'Santali','maithili':'Maithili',
 'garhwali':'Garhwali','kumaoni':'Kumaoni','dogri':'Dogri','mizo':'Mizo','khasi':'Khasi',
}
INDIAN_LANGS = {'Hindi','Tamil','Malayalam','Telugu','Kannada','Punjabi','Marathi','Bengali','Gujarati',
 'Odia','Bhojpuri','Assamese','Urdu','Sanskrit','Konkani','Tulu','Rajasthani','Haryanvi','Kashmiri',
 'Sindhi','Manipuri','Santali','Maithili','Garhwali','Kumaoni','Dogri','Mizo','Khasi'}
# Neighbouring-country broadcasters are not Indian stations - drop them outright.
DROP_CC = {'PK','BD','NP','LK','AF','MM','BT','MV','ID','MY','ZA','GY','TT','FJ','MU','SR'}

STATE_MAP = {
 'tamilnadu':'Tamil Nadu','tamil nadu':'Tamil Nadu','chennai':'Tamil Nadu','coimbatore':'Tamil Nadu',
 'madurai':'Tamil Nadu','trichy':'Tamil Nadu','tiruchirappalli':'Tamil Nadu','salem':'Tamil Nadu','erode':'Tamil Nadu',
 'tirunelveli':'Tamil Nadu','vellore':'Tamil Nadu','thanjavur':'Tamil Nadu','tuticorin':'Tamil Nadu',
 'kerala':'Kerala','kochi':'Kerala','cochin':'Kerala','trivandrum':'Kerala','thiruvananthapuram':'Kerala',
 'kozhikode':'Kerala','calicut':'Kerala','thrissur':'Kerala','kannur':'Kerala','kollam':'Kerala',
 'alappuzha':'Kerala','palakkad':'Kerala','malappuram':'Kerala','kottayam':'Kerala',
 'maharashtra':'Maharashtra','mumbai':'Maharashtra','pune':'Maharashtra','nagpur':'Maharashtra',
 'bombay':'Maharashtra','nashik':'Maharashtra','aurangabad':'Maharashtra','kolhapur':'Maharashtra',
 'solapur':'Maharashtra','thane':'Maharashtra','amravati':'Maharashtra','nanded':'Maharashtra',
 'delhi':'Delhi','new delhi':'Delhi',
 'karnataka':'Karnataka','bangalore':'Karnataka','bengaluru':'Karnataka','mangalore':'Karnataka',
 'mysore':'Karnataka','hubli':'Karnataka','belgaum':'Karnataka','gulbarga':'Karnataka',
 'west bengal':'West Bengal','kolkata':'West Bengal','calcutta':'West Bengal','siliguri':'West Bengal',
 'durgapur':'West Bengal','asansol':'West Bengal','howrah':'West Bengal',
 'telangana':'Telangana','hyderabad':'Telangana','warangal':'Telangana',
 'andhra pradesh':'Andhra Pradesh','andhrapradesh':'Andhra Pradesh','vijayawada':'Andhra Pradesh',
 'visakhapatnam':'Andhra Pradesh','vizag':'Andhra Pradesh','guntur':'Andhra Pradesh',
 'tirupati':'Andhra Pradesh','nellore':'Andhra Pradesh','rajahmundry':'Andhra Pradesh',
 'gujarat':'Gujarat','ahmedabad':'Gujarat','surat':'Gujarat','vadodara':'Gujarat','rajkot':'Gujarat','baroda':'Gujarat',
 'punjab':'Punjab','ludhiana':'Punjab','amritsar':'Punjab','jalandhar':'Punjab','patiala':'Punjab','bathinda':'Punjab',
 'chandigarh':'Chandigarh',
 'rajasthan':'Rajasthan','jaipur':'Rajasthan','jodhpur':'Rajasthan','udaipur':'Rajasthan',
 'kota':'Rajasthan','ajmer':'Rajasthan','bikaner':'Rajasthan',
 'uttar pradesh':'Uttar Pradesh','lucknow':'Uttar Pradesh','kanpur':'Uttar Pradesh','varanasi':'Uttar Pradesh',
 'noida':'Uttar Pradesh','agra':'Uttar Pradesh','meerut':'Uttar Pradesh','ghaziabad':'Uttar Pradesh',
 'allahabad':'Uttar Pradesh','prayagraj':'Uttar Pradesh','gorakhpur':'Uttar Pradesh',
 'bihar':'Bihar','patna':'Bihar','muzaffarpur':'Bihar',
 'madhya pradesh':'Madhya Pradesh','bhopal':'Madhya Pradesh','indore':'Madhya Pradesh',
 'gwalior':'Madhya Pradesh','jabalpur':'Madhya Pradesh','ujjain':'Madhya Pradesh',
 'odisha':'Odisha','orissa':'Odisha','bhubaneswar':'Odisha','cuttack':'Odisha',
 'assam':'Assam','guwahati':'Assam','jharkhand':'Jharkhand','ranchi':'Jharkhand',
 'jamshedpur':'Jharkhand','dhanbad':'Jharkhand','bokaro':'Jharkhand',
 'chhattisgarh':'Chhattisgarh','raipur':'Chhattisgarh',
 'haryana':'Haryana','gurgaon':'Haryana','gurugram':'Haryana','faridabad':'Haryana',
 'uttarakhand':'Uttarakhand','dehradun':'Uttarakhand',
 'himachal pradesh':'Himachal Pradesh','shimla':'Himachal Pradesh',
 'goa':'Goa','panaji':'Goa',
 'jammu and kashmir':'Jammu & Kashmir','jammu & kashmir':'Jammu & Kashmir','srinagar':'Jammu & Kashmir',
 'kashmir':'Jammu & Kashmir','jammu':'Jammu & Kashmir','leh':'Ladakh','ladakh':'Ladakh',
 'manipur':'Manipur','imphal':'Manipur','meghalaya':'Meghalaya','shillong':'Meghalaya',
 'mizoram':'Mizoram','aizawl':'Mizoram','nagaland':'Nagaland','kohima':'Nagaland',
 'tripura':'Tripura','agartala':'Tripura','sikkim':'Sikkim','gangtok':'Sikkim',
 'arunachal pradesh':'Arunachal Pradesh','itanagar':'Arunachal Pradesh',
 'puducherry':'Puducherry','pondicherry':'Puducherry',
 'andaman':'Andaman & Nicobar','port blair':'Andaman & Nicobar','lakshadweep':'Lakshadweep',
}
CITY_RE = re.compile(r'\b(' + '|'.join(sorted((k for k in STATE_MAP if ' ' not in k or k in
    ('new delhi','port blair')), key=len, reverse=True)) + r')\b')

GENRE_RULES = [
 ('Devotional', r'\b(bhakti|devotional|bhajan|kirtan|spiritual|temple|krishna|shiva|hanuman|mantra|gurbani|sikh|jain|christian|gospel|islamic|quran|naat|ayyappa|dharma|vedic|shloka|aarti|katha|guru)\b'),
 ('News & Talk', r'\b(news|talk|samachar|current affairs|radio verita|discussion)\b'),
 ('Classical', r'\b(classical|carnatic|hindustani|raga|raag|semi.?classical|instrumental|sitar|flute|veena|sangeet)\b'),
 ('Ghazal & Sufi', r'\b(ghazal|sufi|qawwali)\b'),
 ('Retro & Oldies', r'\b(retro|oldies|old is gold|golden|nostalgi|vintage|90s|80s|70s|60s|yesteryear|purane|sadabahar|evergreen|rafi|lata|kishore|mukesh)\b'),
 ('Bollywood', r'\b(bollywood|filmi|filmy|hindi (songs|movie|film)|filmson)\b'),
 ('Folk', r'\b(folk|lok geet|village|bihu|lavani|baul)\b'),
 ('Pop & Hits', r'\b(hits|top ?40|chartbusters|pop|dance|party|dj|remix|club|edm|mashup|masti)\b'),
 ('Rock & Indie', r'\b(rock|metal|indie|alternative|grunge|punk)\b'),
 ('Kids & Family', r'\b(kids|children|nursery|rhymes)\b'),
 ('Sports', r'\b(sport|cricket)\b'),
 ('Chill & Lounge', r'\b(jazz|blues|lounge|chill|smooth|relax|meditat|sleep)\b'),
]

# --- Category tiers ---------------------------------------------------------
BRANDS = [
 (r'\bmirchi\b', 'Radio Mirchi'), (r'\bred\s*fm\b', 'Red FM'), (r'\bradio\s*city\b', 'Radio City'),
 (r'\bbig\s*fm\b|\bbig\s*92[.,]?7\b|\b92[.,]?7\s*big\b', 'Big FM'), (r'\bfever\s*fm\b|\bfever\s*104\b', 'Fever FM'),
 (r'\bishq\s*fm\b|\b104\.8\s*ishq\b', 'Ishq FM'), (r'\bradio\s*nasha\b', 'Radio Nasha'),
 (r'\bradio\s*one\b', 'Radio One'), (r'\bradio\s*indigo\b', 'Radio Indigo'),
 (r'\bmy\s*fm\b|\b94[.,]?3\s*my\b', 'MY FM'), (r'\bradio\s*mango\b', 'Radio Mango'),
 (r'\bclub\s*fm\b', 'Club FM'), (r'\bsuryan\b', 'Suryan FM'), (r'\bhello\s*fm\b', 'Hello FM'),
 (r'\bradio\s*dhamaal\b', 'Radio Dhamaal'), (r'\bradio\s*tadka\b', 'Radio Tadka'),
 (r'\bradio\s*misty\b', 'Radio Misty'), (r'\bfriends\s*fm\b', 'Friends FM'),
 (r'\baamar\s*fm\b', 'Aamar FM'), (r'\bradio\s*choklate\b', 'Radio Choklate'),
 (r'\bradio\s*mirchi\b', 'Radio Mirchi'), (r'\bradio\s*sarang\b', 'Radio Sarang'), (r'\bradio\s*mirchi\s*love\b', 'Radio Mirchi'), (r'\bmirchi\s*love\b', 'Radio Mirchi'),
 (r'\bmalayalam\s*radio\s*mango\b', 'Radio Mango'),]
PUBLIC_NAME = re.compile(
 r'(\ball\s*india\s*radio\b|\bakashvani\b|\baakashvani\b|\bvividh?\s*bhar[a-z]*i\b|'
 r'\bfm\s*rainbow\b|\brainbow\s*fm\b|\bfm\s*gold\b|\bprasar\s*bharati\b|\bdoordarshan\b|'
 r'^\s*air\b|\bair\s*(fm|news|rainbow|gold)\b|\bnews\s*on\s*air\b|\bnewsonair\b|\bgyan\s*vani\b|\bgyanvani\b)', re.I)
COMMUNITY = re.compile(r'\b(community\s*radio|community\s*fm|krishi|gramin|vidyalaya|university|college|campus|'
 r'\bpanchayat|\bsewa\b|\bseva\b|radio active|radio udaan|radio macfast|radio mattoli|radio benziger|'
 r'radio media village|radio dhwani|radio namaskar|radio bundelkhand|radio mewat|radio snehi)\b', re.I)
FREQ = re.compile(r'\b\d{2,3}[.,]\d\s*(fm|mhz)?\b|\bfm\s*\d{2,3}[.,]\d\b|\b\d{3,4}\s*am\b', re.I)

def clean_name(n):
    n = unicodedata.normalize('NFKC', (n or '').strip())
    n = re.sub(r'\s+', ' ', n).strip(' -–—|·.,')
    n = re.sub(r'\s*[\(\[]\s*(live|online|hd|india|indian)\s*[\)\]]\s*$', '', n, flags=re.I)
    return n

def key_url(u):
    k = re.sub(r'^https?://', '', (u or '').strip().lower())
    return re.sub(r'[?#].*$', '', k).rstrip('/')

def key_name(n):
    return re.sub(r'[^a-z0-9]+', '', clean_name(n).lower())

def pick_langs(s):
    out = []
    for part in re.split(r'[,;/|]+', ((s.get('languagecodes') or '') + ',' + (s.get('language') or ''))):
        p = part.strip().lower()
        for token in ([p] + re.split(r'\s+', p)):
            v = LANG_MAP.get(token)
            if v and v not in out: out.append(v)
    return out

def pick_state(s):
    for field in (s.get('name'), s.get('tags')):
        c = re.sub(r'\s+', ' ', (field or '').lower()).strip()
        if not c: continue
        if c in STATE_MAP: return STATE_MAP[c]
        for multi in ('tamil nadu','west bengal','andhra pradesh','uttar pradesh','madhya pradesh',
                      'himachal pradesh','arunachal pradesh','jammu and kashmir','new delhi','port blair'):
            if multi in c: return STATE_MAP[multi]
        m = CITY_RE.search(c)
        if m: return STATE_MAP[m.group(1)]
    return ''

def pick_genres(s, langs):
    hay = (s.get('name','') + ' ' + (s.get('tags') or '')).lower()
    g = [label for label, pat in GENRE_RULES if re.search(pat, hay)]
    if not g: g = ['Bollywood'] if 'Hindi' in langs else ['Music']
    return g[:3]

FOREIGN = re.compile(r'\b(usa|u\.s\.a|america|canada|toronto|vancouver|mississauga|brampton|calgary|'
 r'london|birmingham|leicester|bradford|australia|sydney|melbourne|brisbane|perth|'
 r'new zealand|auckland|dubai|abu dhabi|uae|qatar|doha|kuwait|bahrain|oman|muscat|saudi|'
 r'singapore|malaysia|kuala lumpur|bay area|new jersey|new york|chicago|houston|dallas|atlanta|'
 r'seattle|california|georgetown|suriname|mauritius|fiji|trinidad|pakistan|pak|nepal|'
 r'bangladesh|dhaka|colombo|sri lanka)\b', re.I)

def pick_tier(rec):
    name, tags = rec['name'], ' '.join(rec['tags'])
    hay = name + ' ' + tags
    if (rec['cc'] and rec['cc'] != 'IN') or FOREIGN.search(name):
        return 'overseas', ''
    if PUBLIC_NAME.search(name) or PUBLIC_NAME.search(tags):
        return 'public', 'All India Radio'
    for pat, brand in BRANDS:
        if re.search(pat, name, re.I): return 'mainstream', brand
    if COMMUNITY.search(hay): return 'local', ''
    if FREQ.search(name) or CITY_RE.search(name.lower()): return 'local', ''
    return 'web', ''

seen_url, seen_name = {}, {}
stations = []
for s in raw:
    url = (s.get('url_resolved') or s.get('url') or '').strip()
    if not url.startswith(('http://', 'https://')): continue
    if s.get('lastcheckok') != 1: continue
    name = clean_name(s.get('name'))
    if len(name) < 2: continue
    cc = (s.get('countrycode') or '').upper()
    if cc in DROP_CC: continue
    langs = pick_langs(s)
    hay = ((s.get('tags') or '') + ' ' + name).lower()
    if not (cc == 'IN' or any(l in INDIAN_LANGS for l in langs)
            or re.search(r'\b(india|indian|bollywood|desi|hindustani|carnatic)\b', hay)):
        continue

    rec = {
        'id': s.get('stationuuid'), 'name': name, 'url': url,
        'homepage': (s.get('homepage') or '').strip(), 'favicon': (s.get('favicon') or '').strip(),
        'langs': langs, 'country': (s.get('country') or '').strip(), 'cc': cc,
        'codec': (s.get('codec') or '').upper(), 'bitrate': s.get('bitrate') or 0,
        'hls': 1 if s.get('hls') else 0, 'votes': s.get('votes') or 0,
        'clicks': s.get('clickcount') or 0,
        'tags': [t.strip() for t in (s.get('tags') or '').split(',') if t.strip()][:6],
    }
    rec['state'] = pick_state(s)
    rec['genres'] = pick_genres(s, langs)
    rec['tier'], brand = pick_tier(rec)
    if brand: rec['brand'] = brand
    score = rec['clicks'] * 2 + rec['votes'] + (300 if cc == 'IN' else 0) + rec['bitrate'] // 8
    score += {'public': 400, 'mainstream': 500, 'local': 150, 'web': 0, 'overseas': -100}[rec['tier']]
    rec['_score'] = score

    ku, kn = key_url(url), key_name(name)
    prev = seen_url.get(ku) or seen_name.get(kn)
    if prev is not None:
        if score > prev['_score']:
            prev.update(rec)
        else:
            for k in ('favicon', 'homepage', 'state'):
                if not prev.get(k) and rec.get(k): prev[k] = rec[k]
            for l in rec['langs']:
                if l not in prev['langs']: prev['langs'].append(l)
        continue
    stations.append(rec)
    seen_url[ku] = rec; seen_name[kn] = rec

stations.sort(key=lambda r: -r['_score'])
for i, r in enumerate(stations):
    del r['_score']; r['rank'] = i + 1

print('final stations:', len(stations))
print('tiers:', Counter(s['tier'] for s in stations).most_common())
print('with favicon:', sum(1 for s in stations if s['favicon']))
by = defaultdict(Counter)
for s in stations:
    for l in (s['langs'] or ['Other']): by[l][s['tier']] += 1
for l, c in sorted(by.items(), key=lambda kv: -sum(kv[1].values()))[:16]:
    print(f"  {l:11} {sum(c.values()):4}   " + '  '.join(f'{k}={v}' for k, v in c.most_common()))
print('states:', Counter(s['state'] for s in stations if s['state']).most_common(12))
print('genres:', Counter(g for s in stations for g in s['genres']).most_common(14))
for t in ('public','mainstream','local','web','overseas'):
    print(f"\n{t}:", [s['name'] for s in stations if s['tier']==t][:14])
json.dump(stations, open('stations.json','w'), ensure_ascii=False, separators=(',',':'))
print('\nwrote stations.json', os.path.getsize('stations.json'), 'bytes')
