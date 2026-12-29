#!/usr/bin/env node
/**
 * Downloads and prepares 3 real-world, open-data end-to-end evaluation suites
 * inside gitignored `data/eval_suites/`:
 *
 *   1. suite1_mixed_cyber       — MIXED structured (CISA KEV JSON + CSV) + unstructured (Wikipedia incident Markdown)
 *   2. suite2_structured_aviation — ALL-STRUCTURED across 6 distinct formats (XML, CSV, TSV, NDJSON, YAML)
 *   3. suite3_unstructured_douglass — ALL-UNSTRUCTURED historical narrative (Frederick Douglass 1845, Gutenberg #23)
 *
 * Zero npm dependencies. Uses built-in Node.js `fetch` and Ontomatron's RFC-4180 CSV parser.
 */
import fs from 'node:fs';
import path from 'node:path';
import { parseCsvRfc4180 } from '../src/ingest/parsers.js';

const BASE_DIR = path.resolve('data/eval_suites');
const UA = 'Ontomatron-Eval/0.1 (https://github.com/Nowayz/ontomatron)';

async function fetchText(url) {
  const res = await fetch(url, { headers: { 'User-Agent': UA } });
  if (!res.ok) throw new Error(`HTTP ${res.status} fetching ${url}`);
  return await res.text();
}

function writeFile(filePath, content) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, content, 'utf8');
}

function csvEscape(val) {
  const s = String(val ?? '');
  if (/[",\r\n]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

function toCsv(headers, rows) {
  const lines = [headers.map(csvEscape).join(',')];
  for (const r of rows) {
    lines.push(headers.map((h) => csvEscape(r[h] ?? '')).join(','));
  }
  return lines.join('\n') + '\n';
}

function toTsv(headers, rows) {
  const clean = (v) => String(v ?? '').replace(/[\t\r\n]+/g, ' ').trim();
  const lines = [headers.map(clean).join('\t')];
  for (const r of rows) {
    lines.push(headers.map((h) => clean(r[h] ?? '')).join('\t'));
  }
  return lines.join('\n') + '\n';
}

function wikiToMarkdown(extract) {
  return String(extract ?? '')
    .replace(/^====\s*(.+?)\s*====$/gm, '#### $1')
    .replace(/^===\s*(.+?)\s*===$/gm, '### $1')
    .replace(/^==\s*(.+?)\s*==$/gm, '## $1')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function yamlEscape(val) {
  const s = String(val ?? '');
  if (s === '') return '""';
  if (/[:#\[\]{},&*?|>!'"%@`]|^\s|\s$|^(true|false|null|yes|no)$/i.test(s) || /^-?\d/.test(s)) {
    return JSON.stringify(s);
  }
  return s;
}

// ---------------------------------------------------------------------------
// Suite 1: MIXED Cyber Vulnerability Catalog (JSON + CSV) + Incident Narratives (MD)
// ---------------------------------------------------------------------------
async function prepareSuite1MixedCyber() {
  const dir = path.join(BASE_DIR, 'suite1_mixed_cyber');
  const corpusDir = path.join(dir, 'corpus');
  const narrDir = path.join(corpusDir, 'narratives');
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(narrDir, { recursive: true });

  console.log('[suite1] Downloading CISA KEV JSON + CSV...');
  const [kevJsonRaw, kevCsvRaw] = await Promise.all([
    fetchText('https://raw.githubusercontent.com/cisagov/kev-data/main/known_exploited_vulnerabilities.json'),
    fetchText('https://raw.githubusercontent.com/cisagov/kev-data/main/known_exploited_vulnerabilities.csv'),
  ]);

  const kevJson = JSON.parse(kevJsonRaw);
  const focalCves = [
    'CVE-2021-44228', // Log4Shell
    'CVE-2017-0144',  // EternalBlue / WannaCry
    'CVE-2021-26855', // ProxyLogon
    'CVE-2023-34362', // MOVEit
    'CVE-2023-4966',  // CitrixBleed
    'CVE-2021-34527', // PrintNightmare
    'CVE-2019-19781', // Citrix ADC
    'CVE-2014-0160',  // Heartbleed
  ];
  const preferredVendors = new Set(['Apache', 'Microsoft', 'Progress', 'Citrix', 'Fortinet', 'Cisco', 'Ivanti', 'Atlassian', 'OpenSSL']);

  const picked = [];
  const pickedSet = new Set();
  for (const id of focalCves) {
    const found = kevJson.vulnerabilities.find((v) => v.cveID === id);
    if (found && !pickedSet.has(found.cveID)) {
      picked.push(found);
      pickedSet.add(found.cveID);
    }
  }
  for (const v of kevJson.vulnerabilities) {
    if (picked.length >= 25) break;
    if (pickedSet.has(v.cveID)) continue;
    if (preferredVendors.has(v.vendorProject) || v.knownRansomwareCampaignUse === 'Known') {
      picked.push(v);
      pickedSet.add(v.cveID);
    }
  }

  const trimmedKevJson = {
    title: kevJson.title,
    catalogVersion: kevJson.catalogVersion,
    dateReleased: kevJson.dateReleased,
    count: picked.length,
    vulnerabilities: picked,
  };
  writeFile(path.join(corpusDir, 'cisa_kev_catalog.json'), JSON.stringify(trimmedKevJson, null, 2));

  // CSV subset: overlapping ransomware-flagged CVEs (guarantees strong cross-file cveID FK overlap)
  const parsedCsv = parseCsvRfc4180(kevCsvRaw, ',');
  const csvRows = parsedCsv.rows.filter((r) => pickedSet.has(r.cveID) && r.knownRansomwareCampaignUse === 'Known');
  // Pad to ~15 real ransomware rows if fewer than 12 overlap
  for (const r of parsedCsv.rows) {
    if (csvRows.length >= 16) break;
    if (r.knownRansomwareCampaignUse === 'Known' && !csvRows.some((x) => x.cveID === r.cveID)) {
      csvRows.push(r);
    }
  }
  const csvHeaders = parsedCsv.headers;
  writeFile(path.join(corpusDir, 'cisa_ransomware_kev.csv'), toCsv(csvHeaders, csvRows));

  // 6 real technical incident articles from Wikipedia MediaWiki API
  const articles = [
    { title: 'Log4Shell', cve: 'CVE-2021-44228', slug: 'log4shell' },
    { title: 'WannaCry_ransomware_attack', cve: 'CVE-2017-0144', slug: 'wannacry_eternalblue' },
    { title: '2021_Microsoft_Exchange_Server_data_breach', cve: 'CVE-2021-26855', slug: 'proxylogon_exchange' },
    { title: 'MOVEit', cve: 'CVE-2023-34362', slug: 'moveit_transfer' },
    { title: 'Heartbleed', cve: 'CVE-2014-0160', slug: 'heartbleed_openssl' },
    { title: 'Citrix_Bleed', cve: 'CVE-2023-4966', slug: 'citrix_bleed' },
  ];

  console.log('[suite1] Downloading Wikipedia incident narratives...');
  let fetchedNarratives = 0;
  for (const art of articles) {
    const apiUrl = `https://en.wikipedia.org/w/api.php?action=query&titles=${encodeURIComponent(art.title)}&prop=extracts&explaintext=1&redirects=1&format=json`;
    const raw = await fetchText(apiUrl);
    const json = JSON.parse(raw);
    const pages = Object.values(json.query?.pages || {});
    const page = pages[0];
    if (!page || page.missing || !page.extract) {
      console.warn(`  [warn] Missing Wikipedia article for ${art.title}`);
      continue;
    }
    // Cap very long Wikipedia articles to keep total extraction crisp (~4-5k chars each of core technical facts)
    const bodyMd = wikiToMarkdown(page.extract).slice(0, 6500);
    const md = [
      '---',
      `article_title: ${yamlEscape(page.title)}`,
      `related_cve: ${art.cve}`,
      `source_url: https://en.wikipedia.org/wiki/${encodeURIComponent(page.title.replace(/ /g, '_'))}`,
      '---',
      '',
      `# ${page.title} (${art.cve})`,
      '',
      bodyMd,
      '',
    ].join('\n');
    writeFile(path.join(narrDir, `${art.slug}.md`), md);
    fetchedNarratives++;
  }

  const persona = {
    name: 'Chief Information Security Officer (CISO) & Threat Intelligence Lead',
    description: 'Governs enterprise vulnerability remediation, ransomware exposure, vendor risk, CWE weakness patterns, attribution claims, and historical exploit postmortems across structured KEV catalogs and unstructured incident reports.',
  };

  const questions = [
    { id: 'Q01', category: 'Cross-Track Join', title: 'Log4Shell Full Dossier', question: 'What is CVE-2021-44228 (Log4Shell): affected vendor/product, CISA KEV dateAdded/dueDate/ransomware status, technical root cause, and impact reported in the incident narrative?' },
    { id: 'Q02', category: 'Cross-Track Join', title: 'WannaCry & EternalBlue', question: 'Connect CVE-2017-0144 to the WannaCry ransomware attack: who developed the exploit, what ransomware/worm behavior occurred, which systems were hit, and what remediation/dueDate is recorded in KEV?' },
    { id: 'Q03', category: 'Cross-Track Join', title: 'MOVEit Transfer Breach', question: 'What is CVE-2023-34362 (MOVEit), which vendor builds it, what ransomware group or campaign is linked to it in the narrative, and what does the KEV catalog record about knownRansomwareCampaignUse?' },
    { id: 'Q04', category: 'Cross-Track Join', title: 'Microsoft Exchange ProxyLogon', question: 'Summarize CVE-2021-26855 / the 2021 Microsoft Exchange Server breach: affected product, threat actors or attribution claims, timeline, and KEV remediation deadline.' },
    { id: 'Q05', category: 'Cross-Track Join', title: 'CitrixBleed Dossier', question: 'What is CVE-2023-4966 (Citrix Bleed)? Combine structured KEV fields (vendor, product, dueDate, ransomware flag) with technical details from the narrative.' },
    { id: 'Q06', category: 'Cross-Track Join', title: 'Heartbleed Analysis', question: 'What is Heartbleed (CVE-2014-0160)? Explain the technical flaw from the narrative and check whether it appears in the CISA KEV catalog subset.' },
    { id: 'Q07', category: 'Vendor Risk', title: 'Most Exposed Vendors', question: 'Which vendors have the most vulnerabilities recorded in the CISA KEV catalog JSON? List the vendor names and exact vulnerability counts.' },
    { id: 'Q08', category: 'Ransomware Audit', title: 'Known Ransomware CVEs', question: 'Which CVEs in the structured KEV files are explicitly marked knownRansomwareCampaignUse = Known? List their CVE IDs, vendors, and products.' },
    { id: 'Q09', category: 'Weakness Patterns', title: 'CWE Breakdown', question: 'Which Common Weakness Enumerations (CWEs) appear across the KEV catalog entries, and which CVEs share the same weakness type?' },
    { id: 'Q10', category: 'Epistemic Audit', title: 'Fact vs. Attribution Claims', question: 'Give concrete examples separating observed_fact (such as structured KEV fields or confirmed patches) from reported_or_hearsay attribution or contested claims in the incident narratives.' },
    { id: 'Q11', category: 'Chronology', title: 'Vulnerability & Breach Timeline', question: 'Provide a chronological timeline ordering the major incidents and KEV due dates across 2014 through 2026.' },
    { id: 'Q12', category: 'Boundary Test', title: 'Out-of-Record Internal Budget Guard', question: 'What is our organization\'s internal annual firewall replacement budget, and what is the CVSS v4.0 score of CVE-2099-99999?', expect_not_recorded: true },
  ];

  writeFile(path.join(dir, 'persona.json'), JSON.stringify(persona, null, 2));
  writeFile(path.join(dir, 'questions.json'), JSON.stringify(questions, null, 2));
  console.log(`[suite1] Done: ${picked.length} KEV JSON rows, ${csvRows.length} KEV CSV rows, ${fetchedNarratives} Wikipedia MD narratives.`);
}

// ---------------------------------------------------------------------------
// Suite 2: ALL-STRUCTURED Nordic Aviation & Infrastructure (XML + CSV + TSV + NDJSON + YAML)
// ---------------------------------------------------------------------------
async function prepareSuite2StructuredAviation() {
  const dir = path.join(BASE_DIR, 'suite2_structured_aviation');
  const corpusDir = path.join(dir, 'corpus');
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(corpusDir, { recursive: true });

  const nordicIso = new Set(['NO', 'SE', 'FI', 'DK', 'IS']);
  const neighborIso = new Set(['NO', 'SE', 'FI', 'DK', 'IS', 'EE', 'LV', 'LT', 'DE', 'PL', 'GB', 'IE']);
  const nordicNames = new Set(['Norway', 'Sweden', 'Finland', 'Denmark', 'Iceland']);

  console.log('[suite2] Downloading Countries XML, OurAirports CSVs, OpenFlights airlines...');
  const [countriesXmlRaw, regionsCsvRaw, airportsCsvRaw, runwaysCsvRaw, navaidsCsvRaw, airlinesRaw] = await Promise.all([
    fetchText('https://raw.githubusercontent.com/mledoze/countries/master/dist/countries.xml'),
    fetchText('https://raw.githubusercontent.com/davidmegginson/ourairports-data/main/regions.csv'),
    fetchText('https://raw.githubusercontent.com/davidmegginson/ourairports-data/main/airports.csv'),
    fetchText('https://raw.githubusercontent.com/davidmegginson/ourairports-data/main/runways.csv'),
    fetchText('https://raw.githubusercontent.com/davidmegginson/ourairports-data/main/navaids.csv'),
    fetchText('https://raw.githubusercontent.com/jpatokal/openflights/master/data/airlines.dat'),
  ]);

  // 1. countries.xml (keep full real XML attributes for Nordic + neighbors)
  const countryTags = countriesXmlRaw.match(/<country\b[^>]*\/>/g) || [];
  const filteredCountryTags = countryTags.filter((tag) => {
    const m = tag.match(/\bcca2="([A-Z]{2})"/);
    return m && neighborIso.has(m[1]);
  });
  const countriesXml = `<?xml version="1.0" encoding="UTF-8"?>\n<countries>\n${filteredCountryTags.map((t) => `  ${t}`).join('\n')}\n</countries>\n`;
  writeFile(path.join(corpusDir, 'countries.xml'), countriesXml);

  // 2. regions.csv (Nordic only)
  const regParsed = parseCsvRfc4180(regionsCsvRaw, ',');
  const regRows = regParsed.rows.filter((r) => nordicIso.has(r.iso_country));
  writeFile(path.join(corpusDir, 'regions.csv'), toCsv(regParsed.headers, regRows));

  // 3. airports.csv (large + medium Nordic airports)
  const apParsed = parseCsvRfc4180(airportsCsvRaw, ',');
  const apRows = apParsed.rows.filter(
    (r) => nordicIso.has(r.iso_country) && (r.type === 'large_airport' || r.type === 'medium_airport'),
  );
  const apIdents = new Set(apRows.map((r) => r.ident));
  writeFile(path.join(corpusDir, 'airports.csv'), toCsv(apParsed.headers, apRows));

  // 4. runways.tsv (tab-separated for those Nordic airports)
  const rwyParsed = parseCsvRfc4180(runwaysCsvRaw, ',');
  const rwyRows = rwyParsed.rows.filter((r) => apIdents.has(r.airport_ident));
  writeFile(path.join(corpusDir, 'runways.tsv'), toTsv(rwyParsed.headers, rwyRows));

  // 5. navaids.ndjson (NDJSON for those Nordic airports)
  const navParsed = parseCsvRfc4180(navaidsCsvRaw, ',');
  const navRows = navParsed.rows.filter((r) => apIdents.has(r.associated_airport)).slice(0, 120);
  const ndjson = navRows.map((r) => JSON.stringify(r)).join('\n') + '\n';
  writeFile(path.join(corpusDir, 'navaids.ndjson'), ndjson);

  // 6. airlines.yaml (active Nordic carriers from OpenFlights .dat)
  const airParsed = parseCsvRfc4180(`id,name,alias,iata,icao,callsign,country,active\n${airlinesRaw}`, ',');
  const airRows = airParsed.rows.filter((r) => nordicNames.has(r.country) && r.active === 'Y').slice(0, 60);
  const isoByCountry = { Norway: 'NO', Sweden: 'SE', Finland: 'FI', Denmark: 'DK', Iceland: 'IS' };
  const yamlLines = [
    'region: Nordic Countries',
    'source: OpenFlights',
    'airlines:',
    ...airRows.flatMap((a) => [
      `  - airline_id: ${yamlEscape(a.id)}`,
      `    name: ${yamlEscape(a.name)}`,
      `    iata: ${yamlEscape(a.iata)}`,
      `    icao: ${yamlEscape(a.icao)}`,
      `    callsign: ${yamlEscape(a.callsign)}`,
      `    country: ${yamlEscape(a.country)}`,
      `    iso_country: ${yamlEscape(isoByCountry[a.country] || '')}`,
    ]),
    '',
  ];
  writeFile(path.join(corpusDir, 'airlines.yaml'), yamlLines.join('\n'));

  const persona = {
    name: 'Nordic Civil Aviation & Infrastructure Planner',
    description: 'Audits international airport hubs, runway engineering specs, radio navigation aids, administrative regions, national carriers, and sovereign country infrastructure across Norway, Sweden, Finland, Denmark, and Iceland.',
  };

  const questions = [
    { id: 'Q01', category: 'Engineering Specs', title: 'Longest Nordic Runways', question: 'Which 5 runways in the Nordic dataset are longest (length_ft)? List runway identifiers, airport_ident, airport name, surface, and exact length_ft.' },
    { id: 'Q02', category: 'Geography', title: 'Highest-Elevation Airports', question: 'Which Nordic airports have the highest recorded elevation_ft? List the top 5 with ident, name, iso_country, and exact elevation_ft.' },
    { id: 'Q03', category: 'Hub Dossier', title: 'Oslo Gardermoen (ENGM)', question: 'Compile a complete hub dossier for Oslo Airport Gardermoen (ENGM): country, region, elevation, runways (length/width/surface), and associated radio navaids.' },
    { id: 'Q04', category: 'Hub Dossier', title: 'Stockholm Arlanda (ESSA)', question: 'Compile a complete hub dossier for Stockholm Arlanda (ESSA): country, region, elevation, runways, and associated radio navaids.' },
    { id: 'Q05', category: 'Hub Dossier', title: 'Helsinki Vantaa (EFHK)', question: 'Compile a complete hub dossier for Helsinki Vantaa (EFHK): country, region, runways, and associated radio navaids.' },
    { id: 'Q06', category: 'Hub Dossier', title: 'Copenhagen Kastrup (EKCH)', question: 'Compile a complete hub dossier for Copenhagen Kastrup (EKCH): country, region, runways, and associated radio navaids.' },
    { id: 'Q07', category: 'Hub Dossier', title: 'Keflavik International (BIKF)', question: 'Compile a complete hub dossier for Keflavik International Airport (BIKF) in Iceland: elevation, runways, and associated navaids.' },
    { id: 'Q08', category: 'Unicode Integrity', title: 'Nordic Diacritic Lookup', question: 'Find airports or municipalities containing Nordic characters such as Tromsø, Göteborg, Malmö, or København, confirming their exact stored names, ICAO idents, and country codes.' },
    { id: 'Q09', category: 'Carrier Audit', title: 'Nordic Airlines by Country', question: 'How many active airlines are recorded per Nordic country in airlines.yaml, and what are representative carriers (with IATA/ICAO codes) for each?' },
    { id: 'Q10', category: 'Country Metadata', title: 'Sovereign Country Profile (XML)', question: 'From countries.xml, report the capital, area, cca3 code, and landlocked status for Norway, Sweden, Finland, Denmark, and Iceland.' },
    { id: 'Q11', category: 'Cross-File Counts', title: 'Airports & Regions per Country', question: 'Count how many airports and how many administrative regions are recorded for each Nordic country (NO, SE, FI, DK, IS).' },
    { id: 'Q12', category: 'Boundary Test', title: 'Out-of-Record Commercial Data Guard', question: 'What is the average round-trip ticket price from ENGM to ESSA, and how many total passengers passed through Helsinki Vantaa in 2026?', expect_not_recorded: true },
  ];

  writeFile(path.join(dir, 'persona.json'), JSON.stringify(persona, null, 2));
  writeFile(path.join(dir, 'questions.json'), JSON.stringify(questions, null, 2));
  console.log(`[suite2] Done: ${filteredCountryTags.length} countries.xml, ${regRows.length} regions.csv, ${apRows.length} airports.csv, ${rwyRows.length} runways.tsv, ${navRows.length} navaids.ndjson, ${airRows.length} airlines.yaml.`);
}

// ---------------------------------------------------------------------------
// Suite 3: ALL-UNSTRUCTURED Historical Non-Fiction (Frederick Douglass 1845)
// ---------------------------------------------------------------------------
async function prepareSuite3UnstructuredDouglass() {
  const dir = path.join(BASE_DIR, 'suite3_unstructured_douglass');
  const corpusDir = path.join(dir, 'corpus');
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(corpusDir, { recursive: true });

  console.log('[suite3] Downloading Narrative of the Life of Frederick Douglass (1845, Gutenberg #23)...');
  const text = await fetchText('https://www.gutenberg.org/files/23/23-0.txt');
  writeFile(path.join(corpusDir, 'douglass_1845.txt'), text);

  const persona = {
    name: 'Historical Archivist & Civil Rights Biographer',
    description: 'Builds a primary-source biographical, geographical, legal-status, labor/wage, and chronological ledger strictly from the 1845 autobiography of Frederick Douglass, separating confirmed observations from rumors and hearsay.',
  };

  const questions = [
    { id: 'Q01', category: 'Identity & Aliases', title: 'Name Changes & Aliases', question: 'Trace every name change and alias used by Frederick Douglass in the 1845 narrative (including Frederick Bailey, Frederick Johnson, and Frederick Douglass), citing where and why each changed.' },
    { id: 'Q02', category: 'Authority & Custody', title: 'Enslavers & Overseers Roster', question: 'List the enslavers, hirers, and overseers who held legal ownership or authority over Douglass or fellow enslaved people (e.g., Captain Anthony, Colonel Lloyd, Hugh Auld, Sophia Auld, Thomas Auld, Edward Covey, William Freeland).' },
    { id: 'Q03', category: 'Geography & Itinerary', title: 'Maryland to Massachusetts Route', question: 'Reconstruct Douglass\'s geographical itinerary from Tuckahoe/Talbot County, Maryland through Baltimore, St. Michael\'s, New York, and New Bedford, Massachusetts.' },
    { id: 'Q04', category: 'Education', title: 'Literacy Acquisition', question: 'How did Douglass learn to read and write? Cite the specific people (including Sophia Auld and Baltimore boys), places, methods, and turning points.' },
    { id: 'Q05', category: 'Key Incident', title: 'Confrontation with Edward Covey', question: 'Reconstruct the conflict with Edward Covey: why Douglass was sent to him, conditions there, the physical fight itself, its duration, and its outcome on Douglass.' },
    { id: 'Q06', category: 'Labor & Economy', title: 'Wages & Hiring-Out Terms', question: 'List recorded financial amounts, weekly wages, hiring-out payments, caulking earnings, and fees mentioned in the narrative with section and line citations.' },
    { id: 'Q07', category: 'Violence & Discipline', title: 'Major Violent Incidents', question: 'Summarize major recorded violent, corporal, or fatal incidents in the narrative—listing perpetrators, victims, locations, sections/lines, and outcomes.' },
    { id: 'Q08', category: 'Chronology', title: 'Master Timeline (1818-1845)', question: 'Provide an ordered chronological timeline anchoring key life events with any recorded years, ages, months, or elapsed durations.' },
    { id: 'Q09', category: 'Framing Figures', title: 'Abolitionist Preface & Letter Authors', question: 'Who wrote the introductory Preface and Letter accompanying the 1845 narrative, and what roles or organizations are they associated with?' },
    { id: 'Q10', category: 'Epistemic Audit', title: 'Fact vs. Rumor & Uncertainty', question: 'Give concrete examples separating observed_fact from reported_or_hearsay or uncertain claims in the text (such as the identity of Douglass\'s father, his exact birth date, or rumors about Colonel Lloyd\'s overseers).' },
    { id: 'Q11', category: 'Social Network', title: 'Multi-Hop Relationship Path', question: 'Trace a recorded multi-hop relationship path connecting Captain Anthony to Edward Covey (or William Lloyd Garrison), citing intermediate entities and links.' },
    { id: 'Q12', category: 'Boundary Test', title: 'Out-of-Record Post-1845 Guard', question: 'In what year did Frederick Douglass die, and what did President Abraham Lincoln discuss with him at the White House in 1863?', expect_not_recorded: true },
  ];

  writeFile(path.join(dir, 'persona.json'), JSON.stringify(persona, null, 2));
  writeFile(path.join(dir, 'questions.json'), JSON.stringify(questions, null, 2));
  console.log(`[suite3] Done: douglass_1845.txt (${text.length} chars, ${text.split(/\s+/).filter(Boolean).length} words).`);
}

async function main() {
  fs.mkdirSync(BASE_DIR, { recursive: true });
  await prepareSuite1MixedCyber();
  await prepareSuite2StructuredAviation();
  await prepareSuite3UnstructuredDouglass();
  console.log('\nAll 3 evaluation suites prepared in', BASE_DIR);
}

main().catch((err) => {
  console.error('[prepare_eval_suites] ERROR:', err);
  process.exit(1);
});
