/**
 * Which places sit inside which, so a preference such as "Scotland" covers an advert for "Leith, Edinburgh".
 * A short hand-written list, not a geocoder: a place it doesn't know is matched on its own name.
 */

// Towns and cities in Northern Ireland (plus common variants).
const NI_PLACES = [
  "belfast", "lisburn", "newry", "derry", "londonderry", "derry~londonderry", "bangor", "craigavon",
  "portadown", "lurgan", "ballymena", "newtownabbey", "antrim", "coleraine", "omagh", "enniskillen", "armagh", "dungannon",
  "carrickfergus", "holywood", "newtownards", "larne", "banbridge", "cookstown", "magherafelt", "strabane", "limavady",
  "ballymoney", "downpatrick", "comber", "dundonald", "carryduff", "ballyclare", "portrush", "portstewart", "kilkeel",
  "warrenpoint", "dromore", "hillsborough", "moira", "randalstown", "maghera", "ballynahinch", "county antrim",
  "county down", "county armagh", "county tyrone", "county fermanagh", "county londonderry", "co. antrim", "co. down",
  "co antrim", "co down", "titanic quarter", "sydenham",
];

interface Area {
  /** How people and adverts write the area itself. */
  names: string[];
  /** Towns, cities, counties and districts inside it. */
  places?: string[];
  /** Other areas inside it, by key. */
  parts?: string[];
  /** Cities to search on its behalf: the UK job boards search a radius around one point. */
  search?: string[];
  /** Outside Europe, so its names aren't checked for British namesakes. */
  overseas?: true;
}

const country = (names: string, places = ""): Area => ({ names: names.split("|"), places: places ? places.split("|") : [] });

const AREAS: Record<string, Area> = {
  // Cities whose adverts often name only a borough or district.
  london: {
    names: ["london", "greater london", "city of london", "central london"],
    places: "canary wharf|westminster|shoreditch|camden|hackney|islington|southwark|lambeth|tower hamlets|docklands|kings cross|king's cross|paddington|soho|mayfair|battersea|fulham|hammersmith|wandsworth|wimbledon|greenwich|lewisham|croydon|bromley|ealing|wembley|harrow|hounslow|uxbridge|heathrow|twickenham|richmond upon thames|kingston upon thames|barnet|enfield|walthamstow|ilford|romford".split("|"),
  },
  manchester: { names: ["manchester", "greater manchester"], places: "salford|stockport|trafford|altrincham|bolton|oldham|rochdale|bury|wigan|tameside|mediacityuk".split("|") },
  birmingham: { names: ["birmingham"], places: ["solihull", "sutton coldfield", "edgbaston"] },
  newcastle: { names: ["newcastle", "newcastle upon tyne", "tyneside"], places: ["gateshead"], search: ["Newcastle upon Tyne"] },
  edinburgh: { names: ["edinburgh"], places: ["leith"] },
  dublin: { names: ["dublin", "co. dublin", "co dublin"], places: "tallaght|sandyford|swords|blanchardstown|dun laoghaire|dún laoghaire".split("|") },

  // English regions.
  "north west": { names: ["north west", "northwest", "north west england", "north-west"], parts: ["manchester"], places: "liverpool|merseyside|warrington|chester|cheshire|preston|lancashire|blackpool|blackburn|burnley|lancaster|crewe|macclesfield|southport|st helens|runcorn|widnes|carlisle|cumbria|birkenhead".split("|"), search: ["Manchester", "Liverpool"] },
  "north east": { names: ["north east", "northeast", "north east england", "north-east"], parts: ["newcastle"], places: "sunderland|durham|middlesbrough|darlington|tyne and wear|northumberland|hartlepool|stockton-on-tees|teesside".split("|"), search: ["Newcastle upon Tyne"] },
  yorkshire: { names: ["yorkshire"], places: "leeds|sheffield|bradford|york|hull|wakefield|huddersfield|halifax|doncaster|rotherham|barnsley|harrogate|scarborough|grimsby|scunthorpe|dewsbury|keighley".split("|"), search: ["Leeds", "Sheffield"] },
  "west midlands": { names: ["west midlands"], parts: ["birmingham"], places: "coventry|wolverhampton|walsall|dudley|west bromwich|stoke-on-trent|stoke on trent|stafford|staffordshire|warwick|warwickshire|leamington spa|worcester|worcestershire|telford|shrewsbury|shropshire|newcastle-under-lyme|nuneaton|rugby|redditch|tamworth|burton upon trent|hereford|herefordshire".split("|"), search: ["Birmingham"] },
  "east midlands": { names: ["east midlands"], places: "nottingham|nottinghamshire|leicester|leicestershire|derby|derbyshire|lincoln|lincolnshire|northampton|northamptonshire|loughborough|chesterfield|mansfield|kettering|corby".split("|"), search: ["Nottingham"] },
  midlands: { names: ["midlands"], parts: ["west midlands", "east midlands"], search: ["Birmingham", "Nottingham"] },
  "south west": { names: ["south west", "southwest", "south west england", "south-west"], places: "bristol|bath|exeter|plymouth|devon|cornwall|truro|somerset|taunton|gloucester|gloucestershire|cheltenham|swindon|wiltshire|bournemouth|poole|dorset|salisbury|torquay|yeovil|weston-super-mare".split("|"), search: ["Bristol"] },
  "south east": { names: ["south east", "southeast", "south east england", "south-east"], places: "oxford|oxfordshire|reading|berkshire|slough|bracknell|windsor|maidenhead|newbury|brighton|hove|sussex|crawley|portsmouth|southampton|hampshire|winchester|basingstoke|farnborough|surrey|guildford|woking|epsom|kent|canterbury|maidstone|dartford|milton keynes|buckinghamshire|aylesbury|high wycombe|isle of wight|hastings|eastbourne|worthing|folkestone|ashford|tunbridge wells|aldershot|andover|banbury".split("|"), search: ["Reading", "Brighton"] },
  "east of england": { names: ["east of england", "east anglia"], places: "cambridge|cambridgeshire|peterborough|norwich|norfolk|ipswich|suffolk|colchester|chelmsford|essex|southend|basildon|luton|bedford|bedfordshire|stevenage|hertfordshire|watford|st albans|hatfield|hemel hempstead|harlow|bury st edmunds|great yarmouth|lowestoft".split("|"), search: ["Cambridge", "Norwich"] },

  // The four nations, the UK and Ireland.
  england: { names: ["england"], parts: ["london", "north west", "north east", "yorkshire", "midlands", "south west", "south east", "east of england"], search: ["London", "Manchester", "Birmingham"] },
  scotland: { names: ["scotland"], parts: ["edinburgh"], places: "glasgow|aberdeen|aberdeenshire|dundee|inverness|stirling|perth|falkirk|livingston|paisley|renfrewshire|kilmarnock|ayr|ayrshire|dunfermline|kirkcaldy|fife|east kilbride|motherwell|lanarkshire|cumbernauld|greenock|clydebank|grangemouth|dumfries|galloway|lothian|st andrews|elgin|fort william|oban|musselburgh|dalkeith|bathgate|galashiels|scottish borders|scottish highlands".split("|"), search: ["Edinburgh", "Glasgow"] },
  wales: { names: ["wales", "cymru"], places: "cardiff|swansea|newport|wrexham|aberystwyth|llandudno|llanelli|bridgend|merthyr tydfil|barry|cwmbran|pontypridd|caerphilly|carmarthen|pembrokeshire|powys|gwynedd|gwent|conwy|flintshire|deeside".split("|"), search: ["Cardiff", "Swansea"] },
  "northern ireland": { names: ["northern ireland", "n. ireland", "n ireland", "ni"], places: NI_PLACES, search: ["Belfast", "Derry"] },
  "great britain": { names: ["great britain", "britain", "gb"], parts: ["england", "scotland", "wales"], search: ["London", "Manchester", "Edinburgh"] },
  uk: { names: ["united kingdom", "uk", "u.k."], parts: ["great britain", "northern ireland"], search: ["London", "Manchester", "Edinburgh"] },
  ireland: { names: ["ireland", "republic of ireland", "roi", "eire", "éire"], parts: ["dublin"], places: "cork|galway|limerick|waterford|dundalk|drogheda|letterkenny|sligo|athlone|kilkenny|wexford|navan|monaghan|cavan|donegal|kildare|wicklow|meath".split("|") },

  // The rest of Europe: capitals and the main hiring cities.
  austria: country("austria", "vienna|graz|salzburg"),
  belgium: country("belgium", "brussels|antwerp|ghent"),
  bulgaria: country("bulgaria", "sofia"),
  croatia: country("croatia", "zagreb"),
  cyprus: country("cyprus", "nicosia|limassol"),
  czechia: country("czechia|czech republic", "prague|brno"),
  denmark: country("denmark", "copenhagen|aarhus"),
  estonia: country("estonia", "tallinn"),
  finland: country("finland", "helsinki|espoo"),
  france: country("france", "paris|lyon|marseille|toulouse|nice|bordeaux|lille"),
  germany: country("germany|deutschland", "berlin|munich|münchen|hamburg|frankfurt|cologne|köln|stuttgart|düsseldorf|dusseldorf|leipzig"),
  greece: country("greece", "athens|thessaloniki"),
  hungary: country("hungary", "budapest"),
  italy: country("italy", "rome|milan|turin|bologna|florence"),
  latvia: country("latvia", "riga"),
  lithuania: country("lithuania", "vilnius"),
  luxembourg: country("luxembourg"),
  malta: country("malta", "valletta"),
  netherlands: country("netherlands|holland", "amsterdam|rotterdam|the hague|utrecht|eindhoven"),
  poland: country("poland", "warsaw|krakow|kraków|wroclaw|wrocław|gdansk|gdańsk"),
  portugal: country("portugal", "lisbon|porto"),
  romania: country("romania", "bucharest|cluj"),
  slovakia: country("slovakia", "bratislava"),
  slovenia: country("slovenia", "ljubljana"),
  spain: country("spain", "madrid|barcelona|valencia|malaga|málaga|seville"),
  sweden: country("sweden", "stockholm|gothenburg|malmo|malmö"),
  norway: country("norway", "oslo|bergen"),
  switzerland: country("switzerland", "zurich|zürich|geneva|basel|lausanne"),
  iceland: country("iceland", "reykjavik|reykjavík"),
  liechtenstein: country("liechtenstein", "vaduz"),
};
const EU = "ireland austria belgium bulgaria croatia cyprus czechia denmark estonia finland france germany greece hungary italy latvia lithuania luxembourg malta netherlands poland portugal romania slovakia slovenia spain sweden".split(" ");
AREAS.eu = { names: ["eu", "european union"], parts: EU };
AREAS.eea = { names: ["eea", "european economic area"], parts: ["eu", "norway", "iceland", "liechtenstein"] };
AREAS.europe = { names: ["europe"], parts: ["uk", "eea", "switzerland"] };
const COUNTRY_NAMES = new Set(["uk", "great britain", "europe", "eu", "eea", "norway", "switzerland", "iceland", "liechtenstein", ...EU].flatMap((key) => AREAS[key]!.names));

const CITIES = new Set(["london", "manchester", "birmingham", "newcastle", "edinburgh", "dublin"]);

// Enough of the rest of the world to tell "Cambridge, Massachusetts" from Cambridge, and to know which
// relocation places the UK job boards can't search.
const US_STATES = "alabama|alaska|arizona|arkansas|california|colorado|connecticut|delaware|florida|georgia|hawaii|idaho|illinois|indiana|iowa|kansas|kentucky|louisiana|maine|maryland|massachusetts|michigan|minnesota|mississippi|missouri|montana|nebraska|nevada|new hampshire|new jersey|new mexico|north carolina|north dakota|ohio|oklahoma|oregon|pennsylvania|rhode island|south carolina|south dakota|tennessee|texas|utah|vermont|virginia|west virginia|wisconsin|wyoming";
const PROVINCES = "ontario|british columbia|alberta|quebec|manitoba|saskatchewan|nova scotia|new brunswick";
const AUSTRALIAN_STATES = "new south wales|nsw|queensland|tasmania|western australia|south australia";
AREAS["united states"] = { ...country("united states|united states of america|usa|u.s.a.|u.s.|us|america", `${US_STATES}|new york|san francisco|los angeles|chicago|seattle|austin|boston`), overseas: true };
AREAS.canada = { ...country("canada", `${PROVINCES}|toronto|vancouver|montreal|ottawa|calgary`), overseas: true };
AREAS.australia = { ...country("australia", `${AUSTRALIAN_STATES}|sydney|melbourne|brisbane|adelaide`), overseas: true };
AREAS["new zealand"] = { ...country("new zealand", "auckland|christchurch"), overseas: true };
AREAS["united arab emirates"] = { ...country("united arab emirates|uae", "dubai|abu dhabi"), overseas: true };
const ELSEWHERE = "qatar|doha|saudi arabia|riyadh|singapore|hong kong|china|shanghai|japan|tokyo|india|bangalore|bengaluru|mumbai|south korea|seoul|thailand|bangkok|malaysia|south africa|cape town|johannesburg|nigeria|kenya|israel|tel aviv|turkey|istanbul|brazil|mexico|argentina|asia|africa|north america|south america|middle east";
// State and province codes count only in capitals after a comma or bracket ("Dublin, OH"), or at the end of a place ("Dublin OH").
const STATE_CODES = "AL|AK|AZ|AR|CA|CO|CT|DE|FL|GA|HI|ID|IL|IN|IA|KS|KY|LA|ME|MD|MA|MI|MN|MS|MO|MT|NE|NV|NH|NJ|NM|NY|NC|ND|OH|OK|OR|PA|RI|SC|SD|TN|TX|UT|VT|VA|WA|WV|WI|WY|DC";
const ALL_CODES = `${STATE_CODES}|ON|BC|AB|QC|MB|SK|NS|NB|NSW|QLD`;
const codeRe = (codes: string, start = "") => new RegExp(`${start}\\s*[,(]\\s*(?:${codes})(?![A-Za-z0-9.]|-[A-Za-z]|\\s+[A-Z]{3})`);
const US_CODE = codeRe(STATE_CODES);
const CODE_AFTER = codeRe(ALL_CODES, "^");
const SPACED_CODE = new RegExp(`(?<=[A-Za-z.])\\s+(${ALL_CODES})(?=\\s*(?:$|[,;/|()]|[–-](?![A-Za-z])|\\d{5}\\b|USA?\\b))`, "g");
/** "Birmingham AL" → "Birmingham, AL", so a state code is read the same way however it's written. */
const withCommas = (text: string) => text.replace(SPACED_CODE, ", $1");
const COUNTRY_AFTER = /^\s*[,(–-]?\s*(?:united states|u\.s\.|usa|us|america|canada|australia|new zealand|south africa|jamaica)(?![a-z])/i;
const COUNTRY_BEFORE = /(?:\busa?|\bunited states|\bcanada|\baustralia)\s*[-–:>]\s*$/i;
const STATE_AFTER = new RegExp(`^\\s*[,(–-]?\\s*(?:${US_STATES}|${PROVINCES}|${AUSTRALIAN_STATES})(?![a-z])`, "i");
const NEW_BEFORE = /\bnew\s+(?:south\s+)?$/i;

// Reed sometimes gives a postcode as the whole location. Postcode area letters → a place in the lists above.
const POSTCODE_AREAS: Record<string, string> = Object.fromEntries(
  Object.entries({
    london: "E EC N NW SE SW W WC BR CR EN HA IG RM SM TW UB", manchester: "M SK OL BL WN", birmingham: "B", newcastle: "NE", edinburgh: "EH",
    "north west": "L PR BB FY LA CA WA CH CW", "north east": "SR DH TS DL", yorkshire: "LS S BD YO HU WF HD HX DN HG", "west midlands": "CV WV WS DY ST WR TF HR",
    "east midlands": "NG LE DE LN NN", "south west": "BS BA EX PL TQ TR TA GL SN BH DT SP", "south east": "OX RG SL BN PO SO GU KT RH TN ME CT DA HP MK",
    "east of england": "CB PE NR IP CO CM SS LU SG AL WD", scotland: "G AB DD DG FK HS IV KA KW KY ML PA PH TD ZE", wales: "CF SA NP LL LD SY", "northern ireland": "BT",
  }).flatMap(([place, codes]) => codes.split(" ").map((code) => [code, place])),
);
const POSTCODE = /\b([A-Z]{1,2})\d[A-Z\d]?\s*\d[A-Z]{2}\b|(?:^|,)\s*([A-Z]{1,2})\d[A-Z\d]?\s*$/i;

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
// Names that begin or end a different place's name: "ireland" must not match "Northern Ireland".
const PARTIAL: Record<string, string> = {
  ireland: "(?<!northern |(?<![a-z])n\\.? )ireland",
  newcastle: "newcastle(?![ -]under)",
  bury: "bury(?! st)",
};
const term = (t: string) => PARTIAL[t] ?? escapeRe(t);
const termsRe = (terms: string[]) => new RegExp(`(?<![a-z])(?:${terms.map(term).join("|")})(?![a-z])`, "g");

function termsOf(key: string): string[] {
  const area = AREAS[key]!;
  return [...area.names, ...(area.places ?? []), ...(area.parts ?? []).flatMap(termsOf)];
}

const AREA_BY_NAME = new Map(Object.entries(AREAS).flatMap(([key, a]) => a.names.map((name) => [name, key] as const)));
const PLACE_NAMES = new Set([...termsOf("uk"), ...termsOf("ireland")]);
/** A whole field in an advert heading. A place mentioned in a longer
 * instruction is insufficient evidence that the field is just a location. */
export const isPlaceName = (field: string) => PLACE_NAMES.has(field.toLowerCase());
const OVERSEAS_RE = new RegExp(`(?<![a-z])(?:${[...Object.keys(AREAS).filter((k) => AREAS[k]!.overseas).flatMap(termsOf).map(escapeRe), ELSEWHERE].join("|")})(?![a-z])`, "i");
const areaRe = new Map<string, RegExp>();
function reFor(key: string) {
  let re = areaRe.get(key);
  if (!re) areaRe.set(key, (re = termsRe([...new Set(termsOf(key))])));
  return re;
}
const mentions = (text: string, re: RegExp) => text.toLowerCase().search(re) >= 0;

/** Whether the text names one of these places, leaving out namesakes overseas ("London, Ontario", "New York" for York). */
function names(location: string, re: RegExp): boolean {
  const text = withCommas(location);
  for (const m of text.toLowerCase().matchAll(re)) {
    const before = text.slice(0, m.index);
    const after = text.slice(m.index + m[0].length);
    if (NEW_BEFORE.test(before) || STATE_AFTER.test(after) || CODE_AFTER.test(after)) continue;
    // "UK, USA" lists two countries. "London, Canada" is one place.
    if (COUNTRY_NAMES.has(m[0]) || (!COUNTRY_AFTER.test(after) && !COUNTRY_BEFORE.test(before))) return true;
  }
  return false;
}

/** The place itself, without words such as "anywhere in the" or "(hybrid)". */
function bare(text: string): string {
  return text
    .toLowerCase()
    .replace(/\b(?:anywhere|somewhere|elsewhere) (?:in|within|across|from|inside|throughout|around)\b|\b(?:across|throughout|within|all of|mainland|the|hybrid|remote|remotely|on-?site|based|residents?|citizens?|nationwide|(?:various|multiple) locations?|wide|only)\b/g, " ")
    .replace(/[()[\]]/g, " ")
    .replace(/\s+/g, " ")
    .replace(/^(?:[\s,.:\-–]|in\b)+|[\s,\-–]+$/g, "");
}

const ANYWHERE = /^(?:anywhere|everywhere|worldwide|global(?:ly)?|international(?:ly)?|abroad|overseas|any(?: ?where)? (?:location|place)|no preference|flexible)$/;
export const isAnywhere = (place: string) => ANYWHERE.test(place.trim().toLowerCase());

/** Does an advert's location fall inside this place? "Scotland" covers "Leith, Edinburgh". */
export function placeCovers(typed: string, location: string): boolean {
  if (isAnywhere(typed)) return true;
  const place = withCommas(typed);
  const wanted = bare(place);
  if (!wanted || !location.trim()) return false;
  const [head, ...rest] = wanted.split(",").map((s) => s.trim()).filter(Boolean) as [string, ...string[]];
  const abroad = rest.length > 0 && (OVERSEAS_RE.test(rest.join(", ")) || CODE_AFTER.test(place.slice(head.length)));
  const key = AREA_BY_NAME.get(wanted) ?? (abroad ? undefined : AREA_BY_NAME.get(head));
  if (key === "northern ireland") return isNI(location);
  if (key && AREAS[key]!.overseas) return mentions(location, reFor(key)) || (key === "united states" && US_CODE.test(withCommas(location)));
  // "Toronto, Canada" needs both parts. "Harrogate, North Yorkshire" is Harrogate, however the advert writes it.
  if (abroad || (!key && OVERSEAS_RE.test(head))) return [head, ...rest].every((part) => mentions(location, termsRe([part])));
  const code = location.match(POSTCODE);
  const nearby = code && POSTCODE_AREAS[(code[1] ?? code[2])!.toUpperCase()];
  return names(nearby ? `${location}; ${nearby}` : location, key ? reFor(key) : termsRe([head]));
}

/** Could a vague location ("United Kingdom", "Various locations") turn out to be in this place? */
export function mightCover(location: string, place: string): boolean {
  const key = AREA_BY_NAME.get(bare(location));
  return !bare(location) || (!!key && !CITIES.has(key) && placeCovers(location, place));
}

/** Whether some text names a place on these lists, or an American one by its state code. */
export const knownPlace = (text: string) => placeCovers("Europe", text) || OVERSEAS_RE.test(text) || US_CODE.test(withCommas(text));

const COUNTY = /(?:shire|sussex|kent|surrey|essex|norfolk|suffolk|devon|cornwall|somerset|dorset|cumbria|merseyside|fife|lothian|gwent|powys|gwynedd)$|^co(?:unty|\.)?\s/i;
const qualifies = (place: string, of: string) =>
  placeCovers(place, of) || (COUNTY.test(place) && !COUNTY.test(of)) || COUNTRY_AFTER.test(place) || STATE_AFTER.test(place);

/**
 * Places typed one per line. A line listing several ("London, Leeds or Dublin") is split only if every part
 * is a place we know and none qualifies another, so "London, UK" and "Harrogate, North Yorkshire" stay whole.
 */
export function parsePlaces(text: string): string[] {
  const out = new Map<string, string>();
  for (const raw of text.split(/[\n;]+/)) {
    const line = raw.replace(/\s+/g, " ").trim().replace(/[,.]+$/, "");
    if (!line) continue;
    const parts = line.split(/\s*[,/&]\s*|\s+(?:or|and)\s+/i).map((p) => p.trim()).filter(Boolean);
    const list = parts.length > 1 && !AREA_BY_NAME.has(bare(line)) && parts.every(knownPlace) &&
      !parts.some((p, i) => i > 0 && qualifies(p, parts[i - 1]!));
    for (const place of list ? parts : [line]) if (!out.has(place.toLowerCase())) out.set(place.toLowerCase(), place);
  }
  return [...out.values()];
}

/** The UK towns or cities to search for a place, main one first. Empty unless it's a place we know is in the UK. */
export function ukSearchCities(place: string): string[] {
  if (!bare(place) || isAnywhere(place) || !placeCovers("UK", place)) return [];
  const head = place.split(",")[0]!.trim();
  return AREAS[AREA_BY_NAME.get(bare(head)) ?? ""]?.search ?? [head];
}

// Place names shared with somewhere in Great Britain, when the advert says which one it means.
const GB_NAMESAKES = /\bbangor\b(?=.*\b(?:wales|gwynedd)\b)|\bsydenham\b(?=.*\blondon\b)|\bhillsborough\b(?=.*\b(?:sheffield|yorkshire)\b)|\bmoira\b(?=.*\b(?:leicester|derby|swadlincote))/gi;
const NI = termsRe(termsOf("northern ireland"));

export function isNI(location: string | null | undefined): boolean {
  if (!location) return false;
  return /\bBT\d{1,2}\b/i.test(location) || names(location.replace(GB_NAMESAKES, ""), NI);
}

export function isROI(location: string | null | undefined): boolean {
  return !!location && !isNI(location) && names(location, reFor("ireland"));
}
