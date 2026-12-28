# Ontomatron — Mayor’s System of Record Benchmark Report

**Document:** Adventures of Huckleberry Finn (43 chapters, 99 chunks, 109898 words)
**Knowledge Graph:** 650 active entities (285 aliases/disguises, 22 merges) | 838 relations | 468 events | 125 ledger entries
**Provenance Verification:** 3174/3342 (95.0%) quotes verified verbatim in source chunks
**Benchmark Score:** 15/15 passed

| ID | Category | Title | Tools | Citation | Pass | Latency |
|---|---|---|---|---|---|---|
| Q01 | Census & Households | Town Roster & Households | 7 (search_entities, run_readonly_sql) | Yes | PASS | 44.8s |
| Q02 | Identity & Disguises | Aliases & False Identities | 5 (run_readonly_sql) | Yes | PASS | 53.1s |
| Q03 | Legal & Social Status | Status Changes | 7 (run_readonly_sql) | Yes | PASS | 67.9s |
| Q04 | Public Safety | Master Crime & Incident Blotter | 13 (query_events, run_readonly_sql) | Yes | PASS | 65.3s |
| Q05 | Case File | The "Huckleberry Finn Murder" Case File | 21 (search_text, search_entities, query_events, run_readonly_sql) | Yes | PASS | 76.0s |
| Q06 | Case File | Pap Finn Dossier | 6 (search_entities, search_text, get_dossier, query_events, query_ledger) | Yes | PASS | 37.7s |
| Q07 | Fraud Investigation | Con-Artist Activity Report | 24 (search_entities, query_events, query_ledger, search_text) | Yes | PASS | 82.0s |
| Q08 | Geography | Regional Gazetteer | 11 (get_gazetteer, run_readonly_sql) | Yes | PASS | 160.7s |
| Q09 | Movement | Complete River Itinerary | 12 (query_events, search_entities, run_readonly_sql) | Yes | PASS | 91.0s |
| Q10 | Treasury & Property | Financial, Bounty & Estate Ledger | 4 (run_readonly_sql) | Yes | PASS | 65.8s |
| Q11 | Chronology | Master Chronology | 12 (run_readonly_sql) | Yes | PASS | 76.2s |
| Q12 | Civic & Conflicts | Civic Officials & Family Feuds | 5 (search_text, search_entities, query_events) | Yes | PASS | 75.1s |
| Q13 | Social Network | Multi-Hop Relationship Path | 4 (find_shortest_path, search_entities, run_readonly_sql) | Yes | PASS | 20.7s |
| Q14 | Epistemic Audit | Fact vs. Rumor, Lies & Superstition | 6 (run_readonly_sql) | Yes | PASS | 24.2s |
| Q15 | Record Boundary (Negative Test) | Out-of-Record Query Guard | 8 (search_entities, search_text, run_readonly_sql) | Yes | PASS | 20.7s |

---

## Q01: Town Roster & Households (PASS)
> **Mayor Question:** Who are the known residents, households, wards, and dependents in St. Petersburg (and neighboring river towns), and who holds custody, guardianship, or ownership/authority over whom? Cite chapters and lines.

# Residents, Households & Authority in St. Petersburg ("the village") and Neighboring River Towns

**Note:** In the dataset, St. Petersburg is recorded as the entity "the village" (aliases: "Phelps'," "St. Petersburg," "the town") [entity record].

## 1. Households & Residents of the Village (St. Petersburg)

| Household / Person | Status | Citation |
|---|---|---|
| **Widow Douglas** — resides in town; took Huck in as a ward | observed_fact | [CHAPTER I, L406] "The Widow Douglas she took me for her son" |
| **Miss Watson** — lives with the Widow Douglas; owns Jim | observed_fact | [CHAPTER I, L443] "had just come to live with her" |
| **Huckleberry Finn** — resides at Widow Douglas's house | observed_fact | [CHAPTER I, L407] "it was rough living in the house all the time" |
| **Peter Wilks** (deceased) — "no more popular man in town"; his house is in the village | observed_fact | [CHAPTER XXVII, L7416]; [CHAPTER XXIV, L6627] "tell me wher' Mr. Peter Wilks lives?" |
| **Mary Jane, Susan, Joanna Wilks** — Peter's daughters, residents of Peter Wilks's house | observed_fact | [CHAPTER XXIV, L6543] "Mary Jane's nineteen, Susan's fifteen, and Joanna's about fourteen"; [CHAPTER XXVIII, L7642, L7841] |
| **Harvey Wilks** — claimed resident of Sheffield, England | **hearsay** | [CHAPTER XXIV, L6529] "he lives in England—Sheffield—preaches there" |
| **Silas Phelps & Aunt Sally Phelps** — reside in the village (also at their plantation) | observed_fact | [CHAPTER XXXIII, L9406, L9428]; [CHAPTER XXXVII, L10292, L10297] |
| **The Phelps' children** — Aunt Sally's dependents | observed_fact | [CHAPTER XXXII, L8986] "behind her comes her little white children" |
| **The stranger woman** — recent arrival, "I haven't lived here quite two weeks" | observed_fact | [CHAPTER XI, L2450] |
| **The Proctors** — across the river | **hearsay** | [CHAPTER XXVIII, L7843] "them people over on t'other side of the river" |
| **Mr. Lothrop's house** — located in the village | observed_fact | [CHAPTER XXVIII, L7636] |

## 2. Custody, Guardianship & Trusts

- **Widow Douglas → Huck (guardian):** observed_fact [CHAPTER I, L406]; [CHAPTER VI, L1294] "give me to the widow for my guardian."
- **Pap (Huckleberry Finn's father) → Huck (legal custody):** observed_fact [CHAPTER VI, L1335] "the law a-standing ready to take a man's son away from him"; he locked Huck in the log hut [CHAPTER VII, L1541].
- **Judge Thatcher → Huck's money (trustee):** observed_fact [CHAPTER V, L1137] "Judge Thatcher's got it"; [CHAPTER VI, L1340] "The law backs that old Judge Thatcher up and helps him to keep me out o' my property."
- **Miss Watson → Huck (temporary care of clothes):** observed_fact [CHAPTER III, L752] "old Miss Watson on account of my clothes."
- **Aunt Sally Phelps → Huck (adoption):** **plan_or_intent** [CHAPTER THE LAST, L11963] "Aunt Sally she's going to adopt me and sivilize me."
- **Aunt Polly → Tom Sawyer (guardian):** observed_fact [CHAPTER I, L397] "Tom's Aunt Polly, she is"; also over **Sid** [CHAPTER XLII, L11865].

## 3. Enslavement & Ownership of Persons

- **Miss Watson owns Jim:** observed_fact [CHAPTER II, L514] "Miss Watson's big nigger, named Jim"; **freed by will** [CHAPTER XLII, L11799] "she set him free in her will."
- **Silas Phelps holds Jim** (after Tom's switch-swap): observed_fact [CHAPTER XXXIV, L9563].
- **Jim's dependents:** children 'Lizabeth and Johnny [CHAPTER XXIII, L6364] "Po' little 'Lizabeth! po' little Johnny!"; his mother [CHAPTER XXXIX, L10981].
- **Jim Turner owns Bill and Jake Packard** (river towns, not St. Petersburg): observed_fact [CHAPTER XII, L2923–2924].

## 4. Neighboring River Towns

- **The one-horse town** (Arkansaw side, ~3 miles down the bend): **Colonel Sherburn** [CHAPTER XXI, L5913] and **Old Boggs** with his daughter [CHAPTER XXI, L5934, L5900] — observed_fact.
- **The Grangerford household** (Arkansaw, "bottom of Arkansaw"): **Col. Grangerford** owns the Grangerford house [CHAPTER XVIII, L4512]; children Bob, Tom, Buck, Miss Charlotte, Miss Sophia, and the deceased Emmeline [CHAPTER XVIII, L4482–4510].
- **The log shanty** (next door to the raft landing): **an old couple** [CHAPTER XI, L2521] "an old couple that lives next door in the log shanty."
- **The ferry-boat:** the captain claims total authority — observed_fact [CHAPTER XIII, L3138] "I'm the captain and the owner and the mate and the pilot."

**Not recorded in the dataset:** ward boundaries, tax records, or formal legal jurisdictions for the village; the Phelps plantation's exact distance from St. Petersburg.

*Tools called: 7 [search_entities, run_readonly_sql] | Latency: 44.8s*

## Q02: Aliases & False Identities (PASS)
> **Mayor Question:** Which individuals operate under false names, aliases, or disguises (including Huck Finn, the Duke, the King, and Tom Sawyer)? List each alias/disguise, the chapter where it was used, and who was deceived.

# False Names, Aliases & Disguises — Record of the Database

All entries below are **observed_fact** in the dataset (recorded via `uses_alias` / `impersonates` / `deceives` relations). Nicknames and spelling variants are excluded.

## Huckleberry Finn
| Alias/Disguise | Chapter | Deceived / Notes |
|---|---|---|
| "a girl" (women's clothes) | CH X | River crossing disguise |
| Sarah Williams / Mary Williams / Sarah Mary Williams / George Peters / George Elexander / "Sarah Mary Williams George Elexander Peters" (incl. fictional "uncle Abner Moore") | CH XI | **Mrs. Judith Loftus** — "I spotted you for a boy when you was threading the needle" |
| George Jackson | CH XVII | Used with the men he meets ("George Jackson, sir. I'm only a boy.") |
| Mars Jawge | CH XVIII | Role-play in the cabin |
| Adolphus (the duke's page) | CH XXIV | "Jump out and he'p the gentleman, Adolphus" |
| Tom / cousin Tom / **Tom Sawyer** | CH XXXII–XXXIII, XLI | "It's _Tom Sawyer!_" — recorded as impersonation of Tom Sawyer at the Phelps farm |

## The King ("the bald-headed man")
| Alias/Disguise | Chapter | Deceived / Notes |
|---|---|---|
| "the king," "Bilgewater," "Duke" (mutual with the duke) | CH XIX | Raft confederates |
| Louis Sixteenth (Dauphin/King of France) | CH XIX | "these liars warn't no kings nor dukes at all" |
| Edmund Kean the elder | CH XXI | Actor persona |
| **Harvey Wilks** (the dead brother's identity) | CH XXV, XXVIII, XXIX | **Mary Jane Wilks** and the Wilks heirs — "This is Harvey Wilks"; "bein' brothers to a rich dead man" |
| Capet | CH XXVI | Money-guarding ruse |
| (with the duke) | CH XXIII | "the king and the duke fairly laughed their bones loose" — deceives **the village** |

## The Duke ("the Duke of Bridgewater")
| Alias/Disguise | Chapter | Deceived / Notes |
|---|---|---|
| "the duke," "Bilgewater" | CH XIX | Raft confederates |
| Dr. Armand de Montalban, of Paris; Garrick the Younger / David Garrick the younger, of Drury Lane, London; "world-renowned Shakespearian tragedian" | CH XX–XXII | "The duke said that was him"; "DAVID GARRICK THE YOUNGER!" |
| Richard III. | CH XXI | "the duke called himself Richard III." |
| Reverend Elexander Blodgett | CH XXIV | "my name's Blodgett—Elexander Blodgett—Reverend Elexander Blodgett" |
| William (Wilks) | CH XXIX | "they give the pen to the duke"; "I've got some of William's letters, too" |
| (with the king) | CH XXIII | Deceives **the village**; also deceives **Jim** (CH XX, tying him in the wigwam) and **Mary Jane** (CH XXV) |

## Tom Sawyer
| Alias/Disguise | Chapter | Deceived / Notes |
|---|---|---|
| William Thompson; Mr. Archibald Nichols | CH XXXIII | "his name was William Thompson" — escape-plan cover identities |
| Sid Sawyer / Sid | CH XXXIII, XLII | "say, 'Sid Sawyer—'" |
| — | CH XXXIX | Recorded as deceiving **Aunt Sally Phelps**: "I never see a family in such a sweat" |

## Others
- **Jim** — "Sick Arab" (CH XXIV): "Sick Arab—but harmless when not out of his head" — the duke's sideshow deception of the townspeople.
- **Abner Moore** — fictional "uncle" invented by Huck (CH XI): "I come to tell my uncle Abner Moore."
- **mullen-stalk → "Pitchiola"** (CH XXXVIII) — an object, not a person: "call it Pitchiola—that's its right name when it's in a prison" (Tom's romantic renaming).

**Not recorded in the dataset:** specific victims for some aliases (e.g., George Jackson in CH XVII, Adolphus in CH XXIV) beyond the quoted evidence.

*Tools called: 5 [run_readonly_sql] | Latency: 53.1s*

## Q03: Status Changes (PASS)
> **Mayor Question:** Which individuals are enslaved, freed, fugitives, orphans, or estate heirs, and how does each person’s legal or social status change from the start to the end of the record?

# Status Changes Across the Record

## Enslaved persons

| Person | Start | End |
|---|---|---|
| **Jim** | Enslaved by Miss Watson — "Miss Watson's big nigger, named Jim" [CHAPTER II, L514] | **Freed** (see below) |
| **Betsy** | Enslaved by "the old gentleman" — "Betsy (this was a nigger woman)" [CHAPTER XVII, L4079] | No status change recorded |
| **Bill & Jake Packard** | Enslaved by Jim Turner, found bound — "a man stretched on the floor and tied hand and foot" [CHAPTER XII, L2923–2924] | No status change recorded |
| **Silas Phelps / Miss Watson (as owners)** | Jim's ownership passes from Miss Watson to Silas Phelps after the fraudulent sale — "going to help steal that nigger out of slavery" [CHAPTER XXXIV, L9563] | Ownership extinguished by Miss Watson's will |

*Data note: a few relation rows are inverted (e.g., "Miss Watson enslaved_by Jim" [CHAPTER IV, L991]); the evidence quotes confirm the correct direction.*

## Fugitives

- **Jim**: flees after overhearing Miss Watson's plan to sell him to Orleans for $800 (ledger: sale, $800, "she could git eight hund'd dollars for me" [CHAPTER VIII, L1983]); "I lit out mighty quick" [CHAPTER VIII, L1986]. Later recaptured as a runaway and taken to Silas Phelps' place [CHAPTER XXXI, L8643].
- **Huckleberry Finn**: escapes Widow Douglas's "civilized" life [CHAPTER I, L409], then escapes Pap's captivity — saws through the cabin log [CHAPTER VII, L1544] and reaches Jackson's Island [CHAPTER VII, L1609].
- **Pap Finn**: disappears with two strangers after getting money from Judge Thatcher — **hearsay**, not observed fact: "he got drunk, and was around till after midnight" [CHAPTER XI, L2499]. Whereabouts at record's end: unknown.

## Jim's arc: enslaved → fugitive → freed

1. Escapes to Jackson's Island [CHAPTER VIII, L1986].
2. Fraudulently sold by the duke to a man named "Abram Foster" [CHAPTER XXXI, L8858]; recaptured, chained at Phelps' [CHAPTER XLII, L11619].
3. **Legal freedom**: Miss Watson "died two months ago and freed Jim in her will" — "she set him free in her will" [CHAPTER XLII, L11799].
4. **De facto freedom**: Tom's escape plan; "Jim was a free man, and we done it all by ourselves" [CHAPTER XLII, L11755]; "We had Jim out of the chains in no time" [CHAPTER THE LAST, L11914]; Tom pays him forty dollars [CHAPTER THE LAST, L11918].

## Estate heirs / orphans (Wilks case)

- **Peter Wilks**: deceased (legal_status: deceased; "father of Mary Jane").
- **Mary Jane and the Wilks girls**: heirs under the will — "It give the dwelling-house and three thousand dollars, gold, to the girls" [CHAPTER XXV, L6754]. The explicit label "orphan" is **not recorded in the dataset**, though their father is dead.
- **The "heirs" Harvey and William are impostors** (the king and duke) — lie_or_disguise [CHAPTER XXIV, L6558]; they fake a $6,000 inheritance [CHAPTER XXV, L6808] and sell the entire estate at auction [CHAPTER XXVIII, L7984].
- **Resolution**: the corpse is exhumed and the stolen gold found — "here's the bag of gold on his breast!" [CHAPTER XXIX, L8348]; the impostors are seized — "Collar all these four men and the boy" [CHAPTER XXIX, L8290]. **Final disposition of the Wilks estate after the fraud's exposure: not recorded in the dataset.**

## Wards / guardianship

- **Huck**: ward of Widow Douglas ("The Widow Douglas she took me for her son" [CHAPTER I, L406]) and Miss Watson [CHAPTER III, L752]; seized by Pap, who takes his money [CHAPTER V, L1150] and kidnaps him [CHAPTER VI, L1238]. **End**: Aunt Sally Phelps' adoption is **plan_or_intent** — "Aunt Sally she's going to adopt me and sivilize me" [CHAPTER XLIII, L11963]; Huck's counter-plan: "I got to light out for the Territory ahead of the rest" [CHAPTER THE LAST, L11962].
- **Tom Sawyer and Sid**: wards of Aunt Polly throughout — "Tom's Aunt Polly, she is" [CHAPTER I, L397]; no legal-status change (Tom is shot in the calf during the escape [CHAPTER XL, L11203] but recovers).

**Summary of net changes**: Jim (enslaved → fugitive → legally freed by will); Huck (ward → captive of Pap → fugitive → prospective adoptee, with his own plan to flee); the Wilks girls (heirs defrauded, impostors exposed, final estate disposition unrecorded); Pap (whereabouts unknown, hearsay only); Betsy, Bill, and Jake Packard (no recorded change).

*Tools called: 7 [run_readonly_sql] | Latency: 67.9s*

## Q04: Master Crime & Incident Blotter (PASS)
> **Mayor Question:** Summarize the major crimes, frauds, thefts, assaults, kidnappings, mob confrontations, and killings in the record—listing perpetrators, victims, locations, chapters/lines, and outcomes.

# Record of Crimes, Frauds, Thefts, Assaults, Kidnappings, Mob Actions, and Killings

Based on the event log and ledger (46 crime/fraud events, 17 feud/conflict events, 30 ledger theft entries), here is the consolidated record. Epistemic status is noted for each.

---

## 1. Pap Finn's Crimes Against Huck (observed_fact)
- **Robbery of Huck's money**: Pap takes Huck's wages and the $6 he'd hidden; later takes Huck's only dollar, "bit it to see if it was good" [CHAPTER V, L1150]. Outcome: money control passes to Pap.
- **Bullyragging Judge Thatcher**: drunk Pap tries to force Judge Thatcher to surrender Huck's money; Thatcher refuses [CHAPTER V, L1158–1159].
- **Kidnapping/imprisonment of Huck**: Pap confines Huck in the cabin, thrashes him ("He catched me a couple of times and thrashed me") [CHAPTER VI, L1223–1224], and chases him with a clasp-knife, calling him the Angel of Death [CHAPTER VI, L1436–1437]. Outcome: Huck fakes his own death with a pig carcass and escapes [CHAPTER VII, L1576].
- **Public drunken disturbance** with a tin pan; jailed [CHAPTER V, L1172].

## 2. The Wreck Gang — Attempted Murder and Theft (observed_fact / plan_or_intent)
- **Plot to kill Jim Turner**: Packard and Bill debate killing Turner vs. letting the wreck drown him — "He'll be drownded, and won't have nobody to blame" [CHAPTER XII, L2997] (plan_or_intent).
- **Plunder of the wreck**: "the truck the gang had stole off of the wreck" — skiff half full of stolen goods [CHAPTER XIII, L3109; CHAPTER XIV, L3261]. Huck and Jim recover the goods.
- **Huck's counter-plot**: plans to set the gang's boat adrift so the Sheriff can capture them [CHAPTER XII, L3013] (plan_or_intent). Outcome: gang escapes; Turner's cash never recovered [CHAPTER XIII, L3061].

## 3. The "Drownded Man" Murder (hearsay — perpetrator never identified)
- Naked man found shot in the back in a floating house on the river, dead 2–3 days [CHAPTER IX, L2254]; clothes and **$8 in silver** sewn in the coat lining taken by Huck and Jim [CHAPTER X, L2310]. Jim: "I wished I knowed who shot the man" [CHAPTER X, L2300]. **Outcome: unsolved in the record.**

## 4. Grangerford–Shepherdson Feud (observed_fact unless noted)
- **Origin** (hearsay): a lost lawsuit led one man to "up and shot the man that won the suit," starting a thirty-year feud [CHAPTER XVIII, L4588].
- **Killings**: Baldy Shepherdson shoots cousin Bud (~14) [CHAPTER XVIII, L4624]; Grangerfords kill Baldy within a week [CHAPTER XVIII, L4599]; Baldy beats off three Grangerfords, one dying, another the next day [CHAPTER XVIII, L4632]; three Grangerford sons killed [CHAPTER XVIII, L4510]; Buck's father and two brothers killed in ambush [CHAPTER XVIII, L4844].
- **Woodpile confrontation**: Buck and Joe Harper fight off Shepherdsons; both hurt, swim the river [CHAPTER XVIII, L4853]. Outcome: feud continues with more deaths [CHAPTER XVIII, L4864].

## 5. Sherburn–Boggs Killing and Lynch Mob (observed_fact)
- **Old Boggs** rampages through town threatening Colonel Sherburn [CHAPTER XXI, L5855].
- **Sherburn shoots and kills Boggs** in the street — "Bang! goes the first shot, and he staggers back" [CHAPTER XXI, L5920]. Outcome: Boggs dead.
- **Lynch mob forms** to hang Sherburn [CHAPTER XXI, L5972]; Sherburn disperses it with a double-barrel gun and a speech on cowardice — "The crowd washed back sudden, and then broke all apart" [CHAPTER XXII, L6055]. Outcome: mob scatters; no further violence.

## 6. The King and the Duke — Fraud Ring (observed_fact unless noted)
- **Camp-meeting donation scam** under a reformed-pirate persona [CHAPTER XX, L5507] (lie_or_disguise).
- **Fake runaway ad for Jim** with fraudulent $200 reward [CHAPTER XX, L5546–5547].
- **Three-night theatrical fraud**: "Them rapscallions took in four hundred and sixty-five dollars in that three nights" before fleeing [CHAPTER XXIII, L6274–6275].
- **Wilks inheritance fraud** (the major fraud of the record): posing as Peter Wilks's brothers, they defraud the sisters and town — "they've played this family and this town for all they're worth" [CHAPTER XXVI, L7201–7202]. They steal **$415** from the hidden gold [CHAPTER XXV, L6779–6780], assemble a fake $6,000 inheritance [CHAPTER XXV, L6808], and **sell the enslaved people** to traders, separating families [CHAPTER XXVII, L7459–7460].
- **Huck's intervention**: Huck steals the money bag back — "I stole it from them; and I stole it to give to you" — and hides it in Peter Wilks's coffin [CHAPTER XXVIII, L7790; CHAPTER XXVII, L7354]. The king falsely blames servants for the gold's disappearance [CHAPTER XXIX, L8119] (lie_or_disguise).
- **Tar-and-feathering**: a torchlit mob tarred and feathered the king and duke, riding them "astraddle of a rail" through town [CHAPTER XXXIII, L9460]. Outcome: they leave; later schemes fail and they are driven out of towns [CHAPTER XXXI, L8585–8586].
- **Duke threatens Huck** with violence to keep him silent [CHAPTER XXXI, L8838] (plan_or_intent).

## 7. Tom Sawyer's Escape Enterprise — Systematic Theft (observed_fact)
For Jim's rescue, Tom and Huck steal from the Phelps household: sheet and white shirt [CHAPTER XXXV, L9937], watermelon (Tom makes Huck pay a dime) [CHAPTER XXXV, L9951–9952], three case-knives [CHAPTER XXXV, L10061], pewter spoon, brass candlestick, six candles, tin plates [CHAPTER XXXVI, L10150], flour from the cellar [CHAPTER XXXVII, L10286], and a grindstone [CHAPTER XXXVIII, L10659]. Ledger confirms: "they've stole everything they could lay their hands on" [CHAPTER XLI, L11446].
- **Shootout during escape**: pursuers fire on the fleeing party — "a bang, bang, bang! and the bullets fairly whizzed around us"; **Tom shot in the calf** [CHAPTER XL, L11203]. Outcome: Jim freed; Tom wounded but recovers [CHAPTER XLII, L11592].

## 8. Minor/Theft Entries
- **Widow Douglas's silver snuffbox stolen** [CHAPTER III, L766] (hearsay; later recovered per the same entry).
- **Huck's subsistence thefts**: chickens and produce "borrowed" from shore villages [CHAPTER XII, L2818–2825].
- **Canoe stolen from the tow-head** while Huck and Jim slept [CHAPTER XVI, L4005] — perpetrator unknown.
- **Wood-flat theft** collapses the one-legged man's bank scheme [CHAPTER VIII, L2118–2119].

## 9. Not Recorded / Unresolved
- **Identity of the man who shot the drownded man**: Not recorded in the dataset (unsolved).
- **Property crimes by the frauds beyond those listed**: no further amounts recorded.
- **Kidnappings proper**: the only confinement events are Pap's imprisonment of Huck [CHAPTER VI] and Jim's captivity under the Phelpses; no other kidnappings recorded.

**Summary of outcomes**: Pap's reign ends with Huck's fake death and flight; the wreck gang escapes justice; the drownded man's murder stays unsolved; the feud ends with near-total destruction of both families; Sherburn kills Boggs and breaks the mob; the king and duke are tar-and-feathered and run out of town; the Wilks fraud is foiled by Huck; and Jim is freed through the Phelps escape, with Tom wounded.

*Tools called: 13 [query_events, run_readonly_sql] | Latency: 65.3s*

## Q05: The "Huckleberry Finn Murder" Case File (PASS)
> **Mayor Question:** Reconstruct the record of Huckleberry Finn’s staged murder: the physical scene, who townspeople suspected or accused, bounties/rewards posted, public rumors vs. what actually happened.

# Record of Huckleberry Finn's Staged Murder

## 1. The Physical Scene (What Actually Happened)

**Epistemic status: observed_fact** — narrated by Huck himself.

Huck staged the scene in his father Pap's cabin to make pursuers believe robbers had murdered him [CHAPTER VII, L1586–1590]:

- **Bloody axe:** Huck "pulled out some of my hair, and blooded the axe good, and stuck it on the back side, and slung the axe in the corner" [CHAPTER VII, L1590].
- **Pig's blood:** He used a pig (slaughtered off-page) to create the blood evidence.
- **Weighted sack in the river:** He placed a sack of rocks weighted to simulate a body sinking, creating a trail leading to the shore [CHAPTER VII, L1586–1587].
- **Meal-sack trail:** He ripped a hole in a bag of meal with his saw, carried it "about a hundred yards across the grass and through the willows east of the house, to a shallow lake that was five mile wide and full of rushes" — the meal sifted out "and made a little track all the way to the lake." He also dropped Pap's whetstone there "so as to look like it had been done by accident" [CHAPTER VII, L1590].
- **Huck's plan:** He calculated that pursuers would follow the rock-sack trail to the shore and drag the river for his body, follow the meal track to the lake and downstream "to find the robbers that killed me," and never think to look for him alive. He headed for Jackson's Island [CHAPTER VII, L1590].

## 2. Who Townspeople Suspected or Accused

**Epistemic status: hearsay** — reported by a townswoman to Huck (disguised as "Sarah Williams") [CHAPTER XI, L2427–2601].

| Suspect | Town's Reasoning | Status |
|---|---|---|
| **Pap Finn (old Finn)** | "Most everybody thought it at first. He'll never know how nigh he come to getting lynched." He appeared in town the morning after the murder, joined the ferry-boat hunt, then vanished. By nightfall, suspicion shifted away from him. | **hearsay** [CHAPTER XI, L2475] |
| **Jim (runaway enslaved man)** | "Before night they changed around and judged it was done by a runaway nigger named Jim." Jim had disappeared the very night of the murder and hadn't been seen since ten o'clock. | **hearsay** [CHAPTER XI, L2475] |
| **Robbers (fictional)** | The staged evidence (bloody axe, meal trail) was designed to suggest robbers killed Huck and fled — this was Huck's intended narrative. | **observed_fact** (Huck's deliberate deception) [CHAPTER VII, L1590] |

Later, some townspeople even suspected Pap of faking the robbery narrative to get at Huck's money: "people thinks now that he killed his boy and fixed things so folks would think robbers done it, and then he'd get Huck's money without having to bother a long time with a lawsuit" [CHAPTER XI, L2489].

## 3. Bounties / Rewards Posted

**Epistemic status: observed_fact** (recorded in ledger entries) [CHAPTER XI, L2488–2489]:

| Subject | Amount | Payer |
|---|---|---|
| **Jim** (runaway) | **$300** | the village |
| **Old Finn (Pap)** | **$200** | the village |

Verbatim: *"there's a reward out for him—three hundred dollars. And there's a reward out for old Finn, too—two hundred dollars"* [CHAPTER XI, L2488–2489].

## 4. Public Rumors vs. What Actually Happened

| Public Rumor (hearsay) | Reality (observed_fact) |
|---|---|
| Huck Finn was murdered, likely by robbers or by Pap | Huck faked his own murder to escape Pap [CHAPTER VII, L1586–1590] |
| Pap nearly got lynched but escaped before nightfall | Pap came to town, joined the search, then left with "a couple of mighty hard-looking strangers" [CHAPTER XI, L2489] |
| Jim committed the murder and fled | Jim was simply running away from Miss Watson; he had nothing to do with any murder [CHAPTER XI, L2475] |
| Pap may have staged the robbery scene himself to get Huck's money | It was actually Huck who staged the scene — Pap was unaware [CHAPTER VII, L1590] |
| A ferry-boat hunt was organized for Jim | People "was out with 'em on the ferry-boat hunt" [CHAPTER XI, L2491] — **hearsay** |

## 5. Tom Sawyer's Later Confirmation

Tom Sawyer later confirmed to Huck on the road: *"On the road Tom he told me all about how it was reckoned I was murdered, and how pap disappeared pretty soon, and didn't come back no more"* [CHAPTER XXXIII, L9350–9482]. Tom also referenced the staged murder when discussing how to saw Tom out of his bed: *"the way I done before I was murdered that time"* [CHAPTER XXXIV, L9487–9648].

---

**Summary:** The staged murder was entirely Huck's own deception (observed_fact, Ch. VII). The town's suspicions of Pap, Jim, and robbers were all mistaken (hearsay, Ch. XI). Two bounties were posted — $300 for Jim, $200 for Pap — both recorded in the ledger as observed_fact [Ch. XI, L2488–2489]. No evidence of Dr. Robinson being suspected in connection with this event is recorded in the dataset.

*Tools called: 21 [search_text, search_entities, query_events, run_readonly_sql] | Latency: 76.0s*

## Q06: Pap Finn Dossier (PASS)
> **Mayor Question:** Compile Pap Finn’s complete dossier: sightings, custody disputes, drunken or violent incidents, and the final verified account of his death (who discovered his body, where, and when Huck learned).

# DOSSIER: PAP FINN (Huckleberry Finn's father)

**Entity ID 32** — "Huckleberry Finn's father" | Aliases: *Pap, pa, old Finn, the old man, Huck's father*
**Profile:** "He was most fifty, and he looked it" [CHAPTER V, L1053]; "just rags, that was all" [CHAPTER V, L1059]; "a white to make a body's flesh crawl" [CHAPTER V, L1058]. Alcoholic, abusive; "every time he got drunk he raised Cain around town" [CHAPTER VI, L1230–1231].

---

## 1. SIGHTINGS (chronological)

| When | Where | Status | Citation |
|---|---|---|---|
| Before Ch. II | St. Petersburg area | **Hearsay:** "he hain't been seen in these parts for a year or more" | [CHAPTER II, L643–644] |
| Ch. III | The river | **Hearsay (FALSE):** "he was found in the river drownded, about twelve mile above town" | [CHAPTER III, L791] |
| Ch. III | — | **Observed fact (correction):** "this warn't pap, but a woman dressed up in a man's clothes" — the drowned body was a disguised woman, NOT Pap | [CHAPTER III, L800] |
| Ch. IV | Huck's room | **Observed fact:** "there sat pap his own self" — he has returned | [CHAPTER IV, L1038–1039] |
| Ch. V | Huck's room | **Observed fact:** "he had clumb in by the shed" | [CHAPTER V, L1067] |
| Ch. VI | Illinois shore | **Observed fact:** "took me up the river about three mile in a skiff" (kidnaps Huck) | [CHAPTER VI, L1238] |
| Ch. VII | Skiff | **Observed fact:** "it _was_ pap, sure enough—and sober, too" | [CHAPTER VII, L1642] |
| Ch. XI | The village | **Hearsay:** "Pap Finn got drunk after receiving money from Judge Thatcher and left town with two hard-looking strangers, never returning" | [CHAPTER XI, L2499] |

## 2. CUSTODY DISPUTES

- **Guardianship court case:** Judge Thatcher and Widow Douglas petition to take Huck from Pap; the new judge rules "courts mustn't interfere and separate families" — **Pap retains custody** [CHAPTER V, L1164–1165].
- **Jailed twice:** after his midnight disturbance, "jailed him again for a week" [CHAPTER V, L1175].
- **Reform attempt:** the new judge houses Pap, "talked to him about temperance and such things" until Pap weeps and promises reform [CHAPTER V, L1181–1182]; he "signed a pledge—made his mark" at the Widow Douglas's house [CHAPTER V, L1201–1202].
- **Lawsuit:** Pap sues over Huck's $6,000 (entity 74, "Pap's lawyer"); Pap borrows "two or three dollars off of the judge" from Huck's money [CHAPTER VI, L1228–1229].
- **Reward:** "$200" bounty out for old Finn [CHAPTER XI, L2489–2490].

## 3. DRUNKEN / VIOLENT INCIDENTS (all observed_fact)

- Knocks a book across the house, tears up Huck's picture [CHAPTER V, L1114]; takes Huck's only dollar, "He took it and bit it to see if it was good" [CHAPTER V, L1150].
- "he went to Judge Thatcher's and bullyragged him" [CHAPTER V, L1158–1159].
- Midnight tin-pan disturbance: "a-blowing around and cussing and whooping" [CHAPTER V, L1172].
- Signs temperance pledge, then "traded his new coat for a jug of forty-rod" [CHAPTER V, L1206]; rolls off the porch, "broke his left arm in two places," nearly frozen [CHAPTER V, L1208–1209]; ruins the spare room — "they had to take soundings before they could navigate it" [CHAPTER V, L1210–1211].
- **Thrashes Huck** (Ch. VI event); "he rolled out and jumped up on his feet looking wild" [CHAPTER VI, L1435]; "enough whisky there for two drunks and one delirium tremens" [CHAPTER VI, L1399–1400].
- **Lie/disguise:** Tom Sawyer's fabricated tale claims "Your pap's got the small-pox" [CHAPTER XVI, L3886] — *lie_or_disguise*, not fact.

## 4. FINAL VERIFIED ACCOUNT OF HIS DEATH

**The dataset records NO death event for Pap Finn.** The verified record ends with his disappearance:

- **Observed fact:** "pap disappeared pretty soon, and didn't come back no more" [CHAPTER XXXIII, L9453–9454].
- **Final chapter:** "he ain't a-comin' back no mo', Huck" [CHAPTER THE LAST, L11943].
- **Hearsay (unverified):** rumor that he "killed his boy and fixed things so folks would think" and left with two strangers [CHAPTER XI, L2502–2503].
- The drowned body in the river [CHAPTER III, L791] was **not** Pap — it was a woman in disguise [CHAPTER III, L800].

**Who discovered his body, where, and when Huck learned:** **Not recorded in the dataset.** The text never depicts or reports Pap's death; only his permanent disappearance is attested.

*Tools called: 6 [search_entities, search_text, get_dossier, query_events, query_ledger] | Latency: 37.7s*

## Q07: Con-Artist Activity Report (PASS)
> **Mayor Question:** Track every scam run by the Duke and the King along the river (camp meeting, Royal Nonesuch, Wilks inheritance fraud, selling Jim, etc.), the proceeds taken, and how each scam ended.

# Complete Registry of Scams Run by the Duke and the King

Mayor, I have compiled every recorded fraud, deception, and confidence scheme run by the two con men along the river. Below is the full accounting, organized chronologically, with proceeds and outcomes.

---

## SCAM #1: Temperance Revival (Pre-Raft Backstory)

| Field | Detail |
|-------|--------|
| **Perpetrator** | The King (bald-headed man) alone |
| **Location** | An unnamed village |
| **Method** | Ran a temperance revival, charging **ten cents a head** (children and enslaved people free) |
| **Proceeds** | **$5–$6 per night** for about a week |
| **How It Ended** | Rumor spread that he was secretly drinking; a mob gathered to tar and feather him; he fled |
| **Epistemic Status** | Observed fact (self-reported by the King to Huck) |

> *"I'd ben a-runnin' a little temperance revival thar… takin' as much as five or six dollars a night… ten cents a head, children and niggers free"* [CHAPTER XIX, L5066–5070]
> *"they'd tar and feather me and ride me on a rail"* [CHAPTER XIX, L5076]

---

## SCAM #2: Camp-Meeting / Reformed Pirate Sermon

| Field | Detail |
|-------|--------|
| **Perpetrators** | The King (primary); the Duke (planned/printed posters) |
| **Location** | A camp-meeting ground near a one-horse town |
| **Method** | The King charged onto the platform and claimed to be a pirate of thirty years, now reformed. The crowd wept; girls kissed him. He then passed the hat for donations. |
| **Proceeds** | **$87.75** collected (plus he "fetched away a three-gallon" jug of whisky) |
| **How It Ended** | The King got drunk on the whisky he collected, went on a drunken rampage, and the pair fled the town at night |
| **Epistemic Status** | Lie or disguise (the pirate story); observed fact (the collection and flight) |

> *"he was a pirate—been a pirate for thirty years"* [CHAPTER XX, L5485]
> *"the king went all through the crowd with his hat"* [CHAPTER XX, L5507]
> *"he had collected eighty-seven dollars and seventy-five cents"* [CHAPTER XX, L5519–5520]
> *"we slid by, pretty wide away from the town, and didn't hoist our lantern"* [CHAPTER XX, L5570–5571]

---

## SCAM #3: The Royal Nonesuch (Bricksville)

| Field | Detail |
|-------|--------|
| **Perpetrators** | The Duke (wrote posters, managed the show) and the King (performed) |
| **Location** | Bricksville (a one-horse town in a big bend) |
| **Method** | A fraudulent three-night theatrical performance billed as *"The King's Camelopard or The Royal Nonesuch"* — admission 50 cents. The show was a bawdy, absurd farce (Richard III / Romeo and Juliet performed as nonsense). |
| **Proceeds** | **$465** over three nights |
| **How It Ended** | After the third night, the mob came for revenge. The pair had moved the raft downstream and escaped. A townsman later recounted: *"Them rapscallions took in four hundred and sixty-five dollars in that three nights"* |
| **Epistemic Status** | Observed fact |

> *"the duke got out his book and read the parts over"* [CHAPTER XX, L5404]
> *"Them rapscallions took in four hundred and sixty-five dollars in that three nights"* [CHAPTER XXIII, L6274–6275]
> *"We never showed a light till we was about ten mile below the village"* [CHAPTER XXIII, L6261]

---

## SCAM #4: The Wilks Inheritance Fraud

| Field | Detail |
|-------|--------|
| **Perpetrators** | The King (posing as Harvey Wilks, brother of deceased Peter Wilks) and the Duke (posing as William Wilks, another brother) |
| **Location** | A village on the Mississippi (Peter Wilks's estate) |
| **Method** | After overhearing a "young country jake" on a steamboat tell the story of Peter Wilks's death and unclaimed fortune, the pair impersonated the deceased man's long-lost brothers. They staged elaborate grief at the funeral, then claimed the estate. |
| **Sub-frauds within this scheme:** | |
| **(a) The $6,000 "gift"** | They pooled their own money to create a fake $6,000 inheritance, which the King "presented" to Mary Jane Wilks as a gift from the deceased. She entrusted it to the King to invest. |
| **(b) The hidden gold** | They found gold hidden in the cellar; $415 was missing (presumably stolen by one of them). |
| **(c) Selling the enslaved people** | The King sold Jim and other enslaved people to "nigger traders" for three-day drafts, separating families. |
| **(d) Auctioning the estate** | They billed the house, enslaved people, and all property for public auction. |
| **Proceeds** | $6,000 (fake inheritance, from their own pockets — a confidence-building device); $415 in stolen gold; unspecified proceeds from the sale of enslaved people and the estate auction |
| **How It Ended** | Two real brothers (Harvey and William Wilks) arrived from Ohio, contradicting the King's impersonation. A doctor confronted them at a hotel. The crowd seized all four men and marched them to the graveyard to dig up the corpse. Mary Jane escaped via the back way with Huck's help. The frauds were exposed. |
| **Epistemic Status** | Observed fact (the fraud and its exposure); lie or disguise (the impersonation) |

> *"they've played this family and this town for all they're worth"* [CHAPTER XXVI, L7201–7202]
> *"it comes out four hundred and fifteen dollars short"* [CHAPTER XXV, L6779–6780]
> *"they made up the six thousand clean and clear"* [CHAPTER XXV, L6808]
> *"It's the gift of him that lays yonder"* [CHAPTER XXV, L6841]
> *"the king sold them the niggers reasonable, for three-day drafts"* [CHAPTER XXVII, L7459–7460]
> *"everything was sold—everything but a little old trifling lot"* [CHAPTER XXVIII, L7984–7985]
> *"them devils laying there right under her own roof, shaming her and robbing her"* [CHAPTER XXVIII, L7817–7818]
> *"Mary Jane she lit out the back way"* [CHAPTER XXVIII, L7840]
> *"Harvey and William Wilks arrive claiming identity"* [CHAPTER XXIX, L8021]
> *"Collar all these four men and the boy"* [CHAPTER XXIX, L8290]

---

## SCAM #5: Failed Village Schemes (Post-Wilks, Down the River)

| Field | Detail |
|-------|--------|
| **Perpetrators** | Both, together |
| **Location** | Various villages down the river |
| **Method** | A series of failed ventures: temperance lectures, dancing-school, "yellocution," missionarying, mesmerizing, doctoring, fortune-telling |
| **Proceeds** | Negligible — they got "dead broke" |
| **How It Ended** | Driven out of each town; Huck finally escaped when they were fighting |
| **Epistemic Status** | Observed fact |

> *"they tackled missionarying, and mesmerizing, and doctoring"* [CHAPTER XXXI, L8585–8586]

---

## SCAM #6: The Royal Nonesuch, Attempted Again (Final Attempt)

| Field | Detail |
|-------|--------|
| **Perpetrators** | Both, together |
| **Location** | Another village (the Duke was "sticking up a bill for the Royal Nonesuch—three-night performance—like that other time") |
| **Method** | They attempted to run the Royal Nonesuch again, now "dead broke" |
| **Proceeds** | Not recorded in the dataset (the scam was interrupted by Tom Sawyer's arrival and the Phelps farm plot) |
| **How It Ended** | The King got drunk in a doggery at Pikesville after going ashore to check if anyone knew about the Royal Nonesuch. Huck found the Duke posting bills. The pair was then stranded when Tom Sawyer arrived and turned the village into a stage for his romantic adventures. |
| **Epistemic Status** | Observed fact |

> *"sticking up a bill for the Royal Nonesuch—three-night performance—like that other time. They had the cheek, them frauds!"* [CHAPTER XXXI, L8798–8799]
> *"try the Royal Nonesuch another shake"* [CHAPTER XXXI, L8844–8845]
> *"That old fool had made a trade and got forty dollars"* [CHAPTER XXXI, L8831–8832]

---

## Summary Ledger of All Proceeds

| Scam | Proceeds | Chapter |
|------|----------|---------|
| Temperance revival | ~$35–$42 (est. $5–6/night × ~7 nights) | XIX |
| Camp-meeting pirate sermon | **$87.75** | XX |
| Royal Nonesuch (Bricksville) | **$465.00** | XXIII |
| Wilks fraud — stolen gold | **$415.00** | XXV |
| Wilks fraud — fake inheritance (self-funded confidence device) | $6,000 (returned to Mary Jane) | XXV |
| Wilks fraud — sale of enslaved people | Unspecified (three-day drafts) | XXVII |
| Wilks fraud — estate auction | Unspecified | XXVIII |
| Failed village schemes | Negligible | XXXI |
| Royal Nonesuch (final attempt) | Not recorded | XXXI |

---

Mayor, the database records **six distinct scam operations** (plus the pre-raft temperance backstory), with confirmed proceeds totaling at least **$1,000.75** in direct fraud revenue, plus the Wilks estate thefts. Every scam ended either in flight, exposure, or failure. The pattern is consistent: the King performs the deception, the Duke manages logistics, and they flee before the mob arrives.

*Tools called: 24 [search_entities, query_events, query_ledger, search_text] | Latency: 82.0s*

## Q08: Regional Gazetteer (PASS)
> **Mayor Question:** Catalog the named towns, islands, farms, wrecks, rivers, states, and landmarks in the record, their spatial relationships to each other, and the key events occurring at each.

# Gazetteer of the Record — Places, Spatial Relations, and Key Events

Compiled from the `entities`, `relations`, and `events` tables (43 chapters, I–THE LAST). Epistemic status noted where the record flags a place as fictitious or claimed.

## I. Towns & Villages

| Place | Description (per record) | Key events |
|---|---|---|
| **the village** (St. Petersburg, unnamed) | "Town where the duke and king are performing; also referenced as Phelps'" — 60 events, the record's busiest town | Wilks funeral & fraud (Ch. XXV–XXIX); corpse exhumation plot; the king's row with the duke (Ch. XXX); tar-and-feathers mob (Ch. XXXIII); vigilance committee (Ch. XL) |
| **the one-horse town** | "Small town about three miles down the bend with a printing office" | Sherburn–Boggs feud fallout (Ch. XXI–XXII); the duke's Royal Nonesuch campaign via **the printing-office** (Ch. XX) |
| **Goshen** | "Town ten miles up the river, Huck's supposed destination" | Huck's fabricated story to Mrs. Judith Loftus — **plan_or_intent/fabrication**: "I'll fetch Goshen before daylight" [CHAPTER XI] |
| **Pikesville** | "Town near where Jim is being held" | Anchor for the Phelps plantation location (Ch. XXXI–XXXII) |
| **Cairo** | "Town at the confluence of the Ohio and Mississippi Rivers" | Navigation target: "three nights more would fetch us to Cairo" [CHAPTER XV] — **plan_or_intent**; raft nearly passes it in the fog (Ch. XVI) |
| **St. Louis** | "Large city passed on the fifth night, with a spread of lights" | River passage landmark (Ch. II–III era) |
| **Memphis** | "City up the river where enslaved people were sold" | Referenced in Jim's sale context |
| **Bricksville** | "Town where the Royal Nonesuch was performed; source of witnesses against the frauds" | Cited by the king as alibi origin |
| **Booth's Landing** | "Town where Miss Hooker was visiting" | Referenced in the Wilks backstory |
| **Fictitious towns (lie_or_disguise):** Hookerville ("seven miles below"), Hicksville Ohio, Pokeville, various villages | Invented by Huck/Tom/king | "I struck out for this town of Goshen" [CHAPTER XI]; Tom claims Hicksville origin |

## II. Islands

- **Jackson's Island** — "A large island with big timber, five or six miles long, that Huck floats past in the fog." Spatial link: **the river**. Key events: Huck lands [CHAPTER VII, L1678] "I run the canoe into a deep dent in the bank"; discovers Jim [CHAPTER VIII, L1881]; the **cave** shelter [CHAPTER IX, L2161] "found a good big cavern in the rock"; river floods the island [CHAPTER IX, L2210]; camp-fire decoy fools the search party [CHAPTER XII, L2755].
- **woody island** — "Island down the river where Huck hides his raft" (Ch. XXXI).
- **Spanish Island** — claimed hunting ground; **lie_or_disguise** (Tom's fabrication).

## III. Farms, Plantations & Houses

- **Silas Phelps's plantation** (= Phelps' plantation, near Pikesville) — "Plantation where Jim is held; setting of the escape preparations." 40 events. Aunt Sally resides there [CHAPTER XXXII ff.]. Contains: **the hut by the ash-hopper** ("A dark hut where Jim is hidden," 26 events, Ch. XXXIV–XLII), **the lean-to**, **the cellar**, **Phelps's Sawmill** ("Small steam sawmill on the river bank"), **the nigger cabins**, **the nigger-patch**, **the fence**, **the lumber-pile**.
- **the Grangerford house** (Arkansaw) — "A double house with plastered walls, carpets, painted curtains, and a piano." Col. Grangerford resides/owns it [CHAPTER XVIII]. Contains **Emmeline's room** ("They kept Emmeline's room trim and nice" [CHAPTER XVII]). Site of the feud's violence; Huck recovers the raft at **the woodpile** (Ch. XVIII).
- **Widow Douglas's house** — "House where the Widow Douglas lives with Huck and Miss Watson" (Ch. I–V); includes **Huck's room** ("bed, bedclothes, look'n'-glass, and carpet").
- **old log hut** — "Cabin where Pap locks Huck; Huck saws through the log wall to escape" (Ch. VI–VII): "We lived in that old cabin" [CHAPTER VI]; "he locked me in and took the skiff" [CHAPTER VII].
- **Peter Wilks's house** (the village) — "House where Mary Jane and her sisters live and where Peter Wilks's corpse lies" (Ch. XXVII–XXVIII).
- **Miss Watson's house** — "Where Jim was enslaved and overheard the sale plan" (Ch. II, VIII).
- **Judge Thatcher's house** — "House where the new judge takes Pap to reform him" (Ch. IV–V).
- **Colonel Sherburn's house** — "residence with a little front porch and palings"; "They swarmed up towards Sherburn's house" [CHAPTER XXII].
- **Mr. Lothrop's house** — "Country residence about four miles from town where Mary Jane will hide" (Ch. XXVIII).
- **St. Jacques' plantation** — "Fictional plantation forty miles below New Orleans from which Jim supposedly escaped" — **lie_or_disguise** (Jim's fabricated story).

## IV. Wrecks & Vessels as Places

- **the wreck** (steamboat *Walter Scott*) — "Sinking steamboat where the gang of murderers are stranded." Spatial link: **the river**. Key events: Huck and Jim board [CHAPTER XII, L2892] "we fetched the stabboard derrick, and made fast there"; Jim Turner held captive [CHAPTER XII, L2923]; escape by stealing the skiff [CHAPTER XIII, L3072] "I out with my knife and cut the rope, and away we went"; Bill Whipple drowned [CHAPTER XIII, L3190] "all of us was saved but Bill Whipple."
- **the ferry-boat** — "Boat full of people searching for Huck's body with cannon" (Ch. II era); **drift-canoe** — hidden by Huck, "later sunk with rocks near Phelps's sawmill."

## V. Rivers & Water

- **the Mississippi / the river** — the record's central artery; 62+ events. Spatial links: the village, Jackson's Island, the wreck, the tow-head, little creek, St. Louis, Cairo.
- **the Illinois shore** — "Illinois bank of the river, about a quarter mile from camp"; Huck's escape route: "took me up the river about three mile in a skiff" [CHAPTER VI].
- **little creek** — "Creek where the raft is tied up near the one-horse town"; "paddled about a mile up a crick amongst the cypress woods" [CHAPTER XIX].
- **the tow-head** — "Sandbar with cottonwoods where they tied up during the day" (Ch. XVI, XXIV).
- **shallow lake** — "Five-mile-wide lake full of rushes where Huck dumps meal sack."
- **the Ohio River** — implied at Cairo's confluence.

## VI. States & Larger Regions

- **Arkansaw** — "State where the Grangerford farm is located"; spatial link to the Grangerford house and the one-horse town (Ch. XVII–XXII).
- **Missouri** — "State where Huck's family lived"; contains **Pike County** ("County in Missouri where Huck claims to have been born" — **lie_or_disguise**).
- **Illinois** — "State where Cairo is located"; relation: Cairo "located_in" Illinois, "Cairo, at the bottom of Illinois" [CHAPTER XV, observed_fact].
- **the Territory (Indian Territory)** — "destination for adventures"; Tom's plan: "the Territory" [CHAPTER THE LAST] — **plan_or_intent**.
- Foreign references (backstory/fabrication): New Orleans, Baton Rouge, London, Paris, Sheffield, England, France, China, Marseilles, America.

## VII. Landmarks & Miscellaneous Sites

- **cave** — "large cavern in the rock on Jackson's Island"; spatial links: **big scar on the hillside** ("Clump of bushes with a hole leading to the cave"), Jackson's Island.
- **the graveyard** — "Graveyard a mile and a half down the river where the corpse is to be exhumed"; reached via **the river road**; the digging-up event [CHAPTER XXIX].
- **the ferry** — "Ferry landing on the river where Huck overhears men talking" (Ch. VI–VII); links to the village and the Illinois shore.
- **Cave Hollow** — "Hollow near town where the picnic was held," located_in the village [CHAPTER III].
- **the camp-meeting** — "about two miles back in the woods" (Ch. XX); **the church** — "about three miles from the Grangerford house, no lock on door" (Ch. XVIII); **the swamp** — "where Jim hides, protected from dogs by water" (Ch. XVIII); **the public square** — "Location of the auction" (Ch. XXVIII); **the well** — "Where Stephen Dowling Bots fell and drowned" (Ch. XVII); **the cottonwood tree** — "where Huck climbed to watch the fight"; **the path to the mill** — "where pursuers and escapees cross paths" (Ch. XL); **the float house** — "House that floated down the river containing a dead man with gold" (Ch. IX); **the circus** (tent, Ch. XXII); **the hotel / the duke's doggery / the little low doggery** — taverns of the one-horse town; **the Tooleries** and **Castle Deef** — Tom's romantic fictions ("the Castle Deef, in the harbor of Marseilles" [CHAPTER XXXV] — **lie_or_disguise/fantasy**).

## VIII. Principal Spatial Hierarchy (from `relations.spatial_links`)

- the village → the river, Arkansaw
- Jackson's Island → the river; cave → Jackson's Island, big scar on the hillside
- the hut by the ash-hopper → Silas Phelps's plantation; the lean-to → the hut
- the Grangerford house → Arkansaw; Emmeline's room → the Grangerford house
- the wreck → the river; little creek & the tow-head → the river/the Mississippi
- the ferry → the river, the village; Cave Hollow → the village
- Cairo → Illinois; Castle Deef → Marseilles

**Not recorded in the dataset:** precise distances between most towns (only scattered estimates: "three miles down the bend," "a mile and a half down the river," "ten miles up the river," "forty miles below New Orleans"), and any coordinates or county-level mapping beyond Pike County.

*Tools called: 11 [get_gazetteer, run_readonly_sql] | Latency: 160.7s*

## Q09: Complete River Itinerary (PASS)
> **Mayor Question:** Reconstruct Huck and Jim’s chronological route along the Mississippi River from start to finish—major stops, vessels used, companions gained or lost, and why they departed each stop.

# Chronological Route of Huck & Jim on the Mississippi River

Mayor, below is the full reconstruction from the database records. I have organized it by major stops, noting vessels, companions, and reasons for departure.

---

## 1. JACKSON'S ISLAND (Near St. Petersburg, Missouri)

**How they got there:**
- **Jim** escaped from Miss Watson's house after overhearing he would be sold down the river for $800 [CHAPTER VIII, L1983–1986]. He stowed away on a raft, slid overboard when a man came aft with a lantern, and swam to Jackson's Island [CHAPTER VIII, L2029].
- **Huck** faked his own murder and sneaked out from St. Petersburg. He found Jim sleeping near a campfire on the island at dawn [CHAPTER VIII, L1881–1882].

**Companions:** Huck + Jim (reunited).

**Duration:** Several days to weeks. They explored a cavern, stocked supplies, and endured a summer storm and river flood [CHAPTER IX, L2161–2210].

**Why they departed:** The river rose and flooded the island; they caught a section of a lumber raft floating nearby [CHAPTER IX, L2228]. After finding a floating house with a dead man aboard, they collected supplies [CHAPTER IX, L2254–2265]. Eventually, after Huck's disguise as a girl was nearly exposed in town and a search party planned to cross to the island, they slipped downstream at night [CHAPTER XI, L2736].

---

## 2. DRIFTING PAST ST. LOUIS (Night Rafting)

**Vessel:** The lumber raft, camouflaged with cottonwood branches [CHAPTER XII, L2760].

**Companions:** Huck + Jim only.

**Route:** They ran seven to eight hours each night, passing St. Louis on the fifth night [CHAPTER XII, L2799–2811].

**Why they departed:** They stopped at a **wrecked steamboat** to loot it [CHAPTER XII, L2892]. The raft broke loose and drifted away [CHAPTER XII, L3021–3022]. After escaping the wreck in a stolen skiff and recovering the raft [CHAPTER XIII, L3107], they continued on.

---

## 3. THE WRECK & FERRY INCIDENT

**Vessel:** Skiff (stolen from the gang at the wreck), then back to the raft.

**Companions:** Huck + Jim.

**Events:** They encountered the gang of murderers (Jake Packard's crew) at the wreck, escaped silently in the dark [CHAPTER XIII, L3072–3073]. Huck rowed to a ferry-boat to wake the watchman after a storm [CHAPTER XIII, L3112–3113]. They recovered the raft [CHAPTER XIII, L3107].

---

## 4. ISLAND SHELTER & FOG SEPARATION

**Vessel:** Raft, with a small canoe.

**Companions:** Huck + Jim.

**Events:** The raft tore loose in fog while Huck paddled ahead in the canoe [CHAPTER XV, L3476]. Huck chased the raft for hours through dense fog, navigating by whooping, and finally recovered it [CHAPTER XV, L3577]. Huck played a trick on Jim, pretending the whole thing was a dream [CHAPTER XV, L3698].

**Plan:** Reach **Cairo**, sell the raft, and take a steamboat up the Ohio to the free States [CHAPTER XV, L3468].

---

## 5. MISSED CAIRO — STEAMBOAT DESTROYS THE RAFT

**Vessel:** Raft, then canoe.

**Companions:** Huck + Jim.

**Events:** They unknowingly passed Cairo at night in the fog, only realizing it at daylight when they saw the clear Ohio water [CHAPTER XVI, L3984]. The **canoe was stolen** from a tow-head while they slept [CHAPTER XVI, L4005]. They shoved out on the raft after dark [CHAPTER XVI, L4019], but a large **steamboat smashed through the raft**, throwing them both overboard [CHAPTER XVI, L4048].

**Why they departed:** The raft was destroyed. Huck swam to shore with a plank [CHAPTER XVI, L4063] and found a log house.

---

## 6. THE GRANGERFORD HOUSE (Arkansas Side)

**Companions:** Huck alone (Jim not mentioned at this stop).

**Events:** Huck arrived at night, gave the false name "George Jackson" [CHAPTER XVII, L4106], and was admitted to the Grangerford household. He stayed among the aristocratic Grangerfords, caught up in their feud with the Shepherdsons [CHAPTER XVIII, L4588].

**Why he departed:** The feud escalated to violence (Buck shot at Harney Shepherdson [CHAPTER XVIII, L4536]; multiple killings occurred). Huck returned to the river to find Jim.

---

## 7. REUNION WITH JIM — THE DUKE AND THE KING BOARD

**Vessel:** The raft (rebuilt/new).

**Companions gained:** The **Duke** (younger con man, claiming to be the Dauphin/Looy XVII) and the **King** (older man, claiming to be a Duke of Bridgewater) [CHAPTER XIX, L5134–5189]. Both were frauds—Huck recognized them as "low-down humbugs" [CHAPTER XIX, L5240].

**Major stops with the con men aboard:**

| Stop | Chapter | Reason for Stopping | Reason for Leaving |
|------|---------|-------------------|-------------------|
| One-horse town (camp-meeting) | XX | King impersonated a reformed pirate to collect donations [CHAPTER XX, L5485] | Duke seized a printing office; they printed a fake runaway ad for Jim [CHAPTER XX, L5546] |
| One-horse town in Arkansas (Sherburn/Boggs) | XXI–XXII | Duke staged Shakespearean shows; Colonel Sherburn killed Old Boggs [CHAPTER XXI, L5920] | The show failed; they moved on |
| Village (Royal Nonesuch fraud) | XXIII | Three-night theatrical fraud netted $465 [CHAPTER XXIII, L6274] | Crowd arrived with rotten eggs on the third night; Huck and the duke fled to the raft [CHAPTER XXIII, L6247] |
| Wilks village (Peter Wilks estate fraud) | XXIV–XXIX | King and Duke impersonated deceased Peter Wilks's brothers to steal $6,000 [CHAPTER XXV, L6779] | The real Wilks brothers arrived; the impostors were exposed, tarred and feathered, and driven out [CHAPTER XXXIII, L9460] |

---

## 8. SHELTON LANDING / PIKESVILLE — JIM SEPARATED

**Companions lost:** Jim was **captured as a runaway** and taken to the Phelps plantation two miles below Pikesville [CHAPTER XXXI, L8643]. The Duke sold Jim to a man for forty dollars [CHAPTER XXXI, L8662].

**Companions lost:** The Duke and King took the raft while Huck was ashore [CHAPTER XXXI, L8835].

**Huck's movements:** He hid the raft on a woody island and sank the canoe [CHAPTER XXXI, L8779], then walked to town, discovered the frauds had the raft, and trekked through the woods to the Phelps farm [CHAPTER XXXI, L8914].

---

## 9. PHELPS PLANTATION (Mississippi Side, near St. Petersburg)

**Companions:** Huck + Jim (reunited). Tom Sawyer arrived by wagon [CHAPTER XXXIII, L9180].

**Events:** Aunt Sally Phelps mistook Huck for her nephew Tom Sawyer [CHAPTER XXXII, L8923]. Tom devised an elaborate (and absurd) plan to free Jim involving digging, tunnels, and stockade escapes [CHAPTER XXXIV, L9522].

**Resolution:** The war broke out, news came that Jim had been free for two months (Miss Watson had died and freed him in her will), and Tom—upon hearing of it—declared Jim a "slave no more" [CHAPTER XXXIV onward].

---

## Summary Table

| # | Location | Vessel | Companions | Departure Reason |
|---|----------|--------|-----------|-----------------|
| 1 | Jackson's Island | (on foot/swam) | Jim joins | Flood; search party approaching |
| 2 | Past St. Louis | Lumber raft | Jim | Stopped at wreck; raft broke loose |
| 3 | The Wreck | Skiff → raft | Jim | Recovered raft; continued downstream |
| 4 | Fog/islands | Raft + canoe | Jim | Raft torn loose; recovered |
| 5 | Cairo (missed) | Raft | Jim | Steamboat destroyed raft |
| 6 | Grangerford house | (on foot) | Alone | Feud violence |
| 7 | Multiple towns | Raft | + Duke + King | Fraud schemes; mobs; exposure |
| 8 | Pikesville/Phelps farm | (on foot) | Jim recaptured | Duke sold Jim; frauds took raft |
| 9 | Phelps plantation | (stationary) | Jim + Tom Sawyer | Jim freed (Miss Watson's will) |

---

**Not recorded in the dataset:** Exact mileage, precise dates, or the final chapter's resolution of Tom's "revelation" that Jim was already free. The database's event records end with Tom and Huck's escape plans at the Phelps farm [CHAPTER XXXIV–XXXV].

*Tools called: 12 [query_events, search_entities, run_readonly_sql] | Latency: 91.0s*

## Q10: Financial, Bounty & Estate Ledger (PASS)
> **Mayor Question:** List all recorded dollar amounts, trusts, estates, bounties, sales, gifts, and thefts in the ledger (e.g., Huck/Tom gold trusts, bounties, Peter Wilks estate, Royal Nonesuch receipts, Jim’s sale/payment), with chapter and line citations.

All 125 ledger entries retrieved. Here is the complete ledger, grouped by category, with chapter/line citations and epistemic status noted.

## Trusts & the Huck/Tom Gold
- **$6,000 gold treasure** found by Tom & Huck in the robbers' cave — "We got six thousand dollars apiece—all gold" [CHAPTER I, L402] *(observed_fact)*
- **$1/day interest each** from Judge Thatcher's investment — "it fetched us a dollar a day apiece all the year round" [CHAPTER I, L405]
- **$150 half-yearly interest** — "over a hundred and fifty dollars" [CHAPTER IV, L956]
- **$6,000 trust held by Judge Thatcher** — "your six thousand, because if you take it you'll spend it" [CHAPTER IV, L958]; Pap's court attempt [CHAPTER VI, L1221]; "a man worth six thousand dollars and up'ards" [CHAPTER VI, L1342]; "it's all there yet—six thousand dollars and more" [CHAPTER THE LAST, L11937]
- **Sale of Huck's property to Judge Thatcher for $1** — "Here's a dollar for you. Now you sign it." [CHAPTER IV, L986]

## Estates
- **Peter Wilks's estate** — hidden money, "he'd told in it where his money was hid" [CHAPTER XXIV, L6522] *(hearsay)*; "he left three or four thousand in cash hid up som'ers" [CHAPTER XXIV, L6573] *(hearsay)*
- **George Wilks's will**: dwelling-house + **$3,000 gold** to the girls [CHAPTER XXV, L6754]; tanyard, houses, land worth **~$7,000** to Harvey [CHAPTER XXV, L6755]; **$3,000 gold** to Harvey and William [CHAPTER XXV, L6755]
- **Bag of gold found on the corpse's breast** — "here's the bag of gold on his breast!" [CHAPTER XXIX, L8348]
- **Jim's valuation: $1,000** — "a nigger like that is worth a thousand dollars" [CHAPTER XLII, L11649]

## Bounties / Rewards
- **$300 for Jim** — "there's a reward out for him—three hundred dollars" [CHAPTER XI, L2488]
- **$200 for Pap (old Finn)** [CHAPTER XI, ~L2490]
- **$200 fake reward** in the duke's handbill — "$200 reward" [CHAPTER XX, L5547] *(lie_or_disguise)*
- **$200 for Jim** — "There's two hunderd dollars reward on him" [CHAPTER XXXI, L8656]
- **Miss Watson's reward for Jim** — amount not recorded [CHAPTER XXXI, L8736]

## Sales
- Tom pays **5¢** for three candles — "Tom laid five cents on the table for pay" [CHAPTER II, L556]
- **Jim's sale price to Orleans: $800** — "she could git eight hund'd dollars for me" [CHAPTER VIII, L1983]
- **Barlow knife, 25¢** — "a bran-new Barlow knife worth two bits" [CHAPTER IX, L2275]
- Pap's log-raft sale at wood-yards [CHAPTER VII, L1541] *(plan_or_intent)*; raft sale at Cairo [CHAPTER XV, L3468] *(plan_or_intent)*
- **Stranger sells his chance in Jim for $40** — "he sold out his chance in him for forty dollars" [CHAPTER XXXI, L8662]
- **Duke sold Jim; amount unknown** — "sold him, and never divided with me, and the money's gone" [CHAPTER XXXI, L8858]
- **Mare**: "I wouldn't take a hundred dollars for that horse now" [CHAPTER XXXIII, L9265]; "I'd a sold her for fifteen before" [CHAPTER XXXIII, L9266]
- **Peter Wilks estate auctions**: house/property billed [CHAPTER XXVII, L7454]; payment due a day after [CHAPTER XXVIII, L7734]; "everything was sold—everything but a little old trifling lot" [CHAPTER XXVIII, L7984]
- **Enslaved people sold on three-day drafts** [CHAPTER XXVII, L7459]; proceeds in bank [CHAPTER XXVII, L7548]; sale uncollectable [CHAPTER XXVIII, L7592] *(plan_or_intent)*

## Gifts
- **$6,000 each to Tom and Huck** [CHAPTER I, L402]
- Tom's **5¢** to Tommy Barnes — "Tom give him five cents to keep quiet" [CHAPTER II, L732]
- **$20 gold piece** from Mr. Parker [CHAPTER XVI, L3904]; **$20** from his companion [CHAPTER XVI, L3909]
- Jim's **10¢** to Balum [CHAPTER XVIII, L2128]; Balum's **10¢** to the poor [CHAPTER XVIII, L2131]; Jim's **10¢ each** to workers — "I gin 'm ten cents apiece" [CHAPTER XVIII, L4761]
- Tom's **dime** — "Tom give him a dime, and said we wouldn't tell nobody" [CHAPTER XXXIV, L9739]
- Huck's **10¢** to the king [CHAPTER XXXI, L8848]; **10¢** watermelon compensation [CHAPTER XXXV, L9952]
- **Tom gives Jim $40** — "Tom give Jim forty dollars for being prisoner for us" [CHAPTER THE LAST, L11918]

## Thefts
- Widow Douglas's **silver snuffbox** [CHAPTER III, L766] *(hearsay)*
- **Pap takes Huck's $1** [CHAPTER V, L1150]
- **$8 in silver** from the drownded man's coat — "found eight dollars in silver sewed up in the lining" [CHAPTER X, L2310]
- **Wood-flat stolen**, collapsing Jim's bank scheme [CHAPTER VIII, L2118]
- **Huck steals the fraudsters' bag of money** for Mary Jane, hides it in the coffin — "I stole it from them; and I stole it to give to you" [CHAPTER XXVIII, L7790]
- **Bag of gold** falsely blamed on servants [CHAPTER XXIX, L8099] *(lie_or_disguise)*; king's concealment [CHAPTER XXX, L8407]
- Escape-kit thefts: sheet & shirt [CHAPTER XXXV, L9937], watermelon [L9951], three case-knives [L10061]; flour [CHAPTER XXXVII, L10286]; missing spoon [L10337], sheet [L10360], candlestick [L10376]
- **Phelps plantation goods** — "they've stole everything they could lay their hands on" [CHAPTER XLI, L11446]; Tom & Huck's haul [CHAPTER XLII, L11735]

## Royal Nonesuch & King/Duke Schemes
- Show admissions: **25¢ / 10¢ children** [CHAPTER XXI, L5736] *(plan_or_intent)*; tragedy **50¢** [CHAPTER XXII, L6168]; **quarter** to door-tender [CHAPTER XXIII, L6242]
- **$465 total take, three nights** — "Them rapscallions took in four hundred and sixty-five dollars in that three nights" [CHAPTER XXIII, L6274]
- King's missionarying: **$87.75** [CHAPTER XX, L5519]; camp-meeting hat pass [CHAPTER XX, L5507]
- Duke's printing: **$4** horse bills [CHAPTER XX, L5530]; **$4** ads [L5532]; **$1.50** subscriptions [L5533]; paper **$2/yr** [L5533]; day total **$9.50** [L5542]; phrenology plan **10¢/25¢** [L5360] *(plan_or_intent)*
- King's lie: kings "get a thousand dollars a month" [CHAPTER XIV, L3288] *(lie_or_disguise)*; Pap's fabricated **$16** remainder [CHAPTER XX, L5268] *(lie_or_disguise)*

## Jim's Speculations & Other Income
- Jim: **$14** savings → **$10** cow → hide/taller **$1.10** → **$5.10** left → **$5** in the one-legged man's bank promising **$35** [CHAPTER VIII, L2084–L2111]
- Drift-canoe worth **$10** — "she's worth ten dollars" [CHAPTER VII, L1499]
- Temperance revival: **$5–6/night**, **10¢ a head** [CHAPTER XIX, L5068–5069]
- Pap borrows **$3** [CHAPTER V, L1170]; **$2–3** [CHAPTER VI, L1228]; trades coat for forty-rod [CHAPTER V, L1206]
- Yawl fare **$1/mile** [CHAPTER XXIV, L6620]; seven-up **5¢/game** [CHAPTER XX, L5354]; king's **$40** trade [CHAPTER XXXI, L8831]; Huck's **$20 gold piece** carried [CHAPTER XXII, L6061]; **10¢** offered to Huck [CHAPTER XXXI, L8816] *(lie_or_disguise)*; Mrs. Hotchkiss's **$2** [CHAPTER XLI, L11441]

## Debts, Plans & Unquantified Entries
- Deacon Winn's pork loss [CHAPTER III, L766] *(hearsay)*; Huck's palace plan [CHAPTER III, L895] *(plan_or_intent)*; wreck plunder & Jim Turner's share [CHAPTER XIII, L3061, L3109]; Jim Hornback's bill [CHAPTER XIII, L3217] *(plan_or_intent)*; Packard/Bill stateroom rustling [CHAPTER XII, L2993] *(plan_or_intent)*; purse of gold for the doctor's silence [CHAPTER XL, L11280] *(plan_or_intent)*; Aunt Polly's letters [CHAPTER XLII, L11865, L11890]; missing shirt/candles [CHAPTER XXXVII, L10280].

**Note:** Entries marked amount = 0 or null indicate the text records the transaction but no dollar figure — those amounts are **not recorded in the dataset**.

*Tools called: 4 [run_readonly_sql] | Latency: 65.8s*

## Q11: Master Chronology (PASS)
> **Mayor Question:** Provide an ordered timeline anchoring key events with the relative time cues, seasons, river conditions, and elapsed durations recorded in the dataset.

# Ordered Timeline — Key Events with Relative Time Cues, Seasons, River Conditions & Elapsed Durations

Below is the dataset's chronological spine (ordered by `time_order_index`), anchored to the relative time cues, seasons, river conditions, and elapsed durations actually recorded. Epistemic status is flagged: **[FACT]** observed_fact · **[HEARSAY]** · **[LIE/DISGUISE]** · **[SUPERSTITION]** · **[PLAN]** plan_or_intent.

## Backstory (before the narrative present)
- **Robbers' treasure found & invested** — "before the story's present" [FACT] [CHAPTER I, L401]. Each boy gets $6,000, earns $1/day interest.
- **Widow Douglas takes Huck in** — "after finding the treasure" [FACT] [CHAPTER I, L406].
- **Huck escapes civilization** — "after initial period of civilization" [FACT] [CHAPTER I, L409].

## Chapter I–II (Village / Torn Sawyer's Gang)
- **Huck sneaks out to meet Tom** — "after midnight" [FACT] [CHAPTER I, L500].
- **Gang initiations & oath** [FACT] [CHAPTER II, L609, L655].
- **Gang elects captains; next meeting set** — "next week" [FACT] [CHAPTER II, L739].
- **Huck sneaks home** — "just before day was breaking" [FACT] [CHAPTER II, L743].

## Chapter III (Pap rumor / Sunday-school)
- **Drowned body found in river** — "about a year after Pap disappeared" **[HEARSAY]** [CHAPTER III, L791]. Townspeople believe it's Pap; Huck knows it isn't.
- **Sunday-school picnic raid** — "Saturday" [FACT] [CHAPTER III, L829].
- **Huck rubs the lamp** — "two or three days later" [FACT] [CHAPTER III, L894].

## Chapter IV–V (Winter / Pap returns)
- **Huck attends school** — "three or four months into winter" [FACT] [CHAPTER IV, L907].
- **Devil-cross tracks in snow** — "one morning, winter" [FACT] [CHAPTER IV, L944].
- **Jim consults hair-ball** — "that night" **[SUPERSTITION]** [CHAPTER IV, L994].
- **Pap found in Huck's room** — "that night" [FACT] [CHAPTER IV, L1038].
- **Pap bullyraggs Judge Thatcher** — "Next day" [FACT] [CHAPTER V, L1158].
- **Pap jailed twice** — "next day … jailed for a week" [FACT] [CHAPTER V, L1175].
- **Old man frozen after spree** — "towards daylight / after sun-up" [FACT] [CHAPTER V, L1208].

## Chapter VI (Spring / Kidnapping)
- **Pap kidnaps Huck to Illinois shore** — "spring" [FACT] [CHAPTER VI, L1238]. **Huck held captive "two months or more."**
- **Pap's delirium tremens** — "after supper … late at night" [FACT/SUPERSTITION] [CHAPTER VI, L1419, L1327].

## Chapter VII (Huck's escape / fake death)
- **Pap locks Huck in cabin** — "about half-past three" [FACT] [CHAPTER VII, L1541].
- **Huck escapes by sawing log wall** — "after Pap got a good start" [FACT] [CHAPTER VII, L1544].
- **Finds/hides drift-canoe** — "morning after sun-up" [FACT] [CHAPTER VII, L1497].
- **Stages fake death (wild pig)** — "afternoon" [FACT] [CHAPTER VII, L1576].
- **Escapes down river in canoe** — "about dark" [FACT] [CHAPTER VII, L1609].
- **Passes ferry landing** — "nearly three o'clock" [FACT] [CHAPTER VII, L1655].

## Chapter VIII (Jackson's Island / finding Jim)
- **Ferry-boat search for Huck's body** — "after eight o'clock in the morning … about an hour later" [FACT] [CHAPTER VIII, L1718, L1778].
- **Huck's three-day routine on island** — "three days and nights" [FACT] [CHAPTER VIII, L1800].
- **Paddles to Illinois shore** — "night, after moonrise" [FACT] [CHAPTER VIII, L1840].
- **Discovers Jim** — "dawn" [FACT] [CHAPTER VIII, L1881].
- **Jim's escape from Miss Watson** — "one night" [FACT] [CHAPTER VIII, L1986].
- **Jim stows away on raft** — "night, about six in the morning" [FACT] [CHAPTER VIII, L1988].

## Chapter IX (Cavern / floating house / RIVER FLOOD)
- **Summer storm on island** — "after moving supplies to the cavern" [FACT] [CHAPTER IX, L2185].
- **River flooding the island** — "ten or twelve days" [FACT] [CHAPTER IX, L2210]. *River condition: island flooded; they paddle in the canoe.*
- **Find lumber raft** — "one night" [FACT] [CHAPTER IX, L2228].
- **Discover floating house** — "another night, just before daylight" [FACT] [CHAPTER IX, L2235].
- **Dead man found inside** — "at daylight after boarding" [FACT] [CHAPTER IX, L2254].
- **Canoe trip to Illinois shore** — "pretty broad day" [FACT] [CHAPTER IX, L2293].

## Chapter X–XI (Disguise / search / Goshen)
- **Jim's snakebite** — "Friday night"; **laid up "four days and nights"** [FACT] [CHAPTER X, L2333].
- **Death of Old Hank Bunker** — "less than two years after looking at the moon" **[HEARSAY]** [CHAPTER X, L2369].
- **Huck disguised as a girl** [FACT/LIE] [CHAPTER X, L2395].
- **Huck's cover-story journey to Goshen** — "three nights" **[LIE/DISGUISE]** [CHAPTER XI, L2639].
- **Huck flees Mrs. Loftus's house** — "after eleven o'clock" [FACT] [CHAPTER XI, L2708].
- **Huck & Jim flee down river** — "nighttime, after eleven" [FACT] [CHAPTER XI, L2736].

## Chapter XII–XIII (Raft / steamboat wreck)
- **Departure below island** — "close on to one o'clock" [FACT] [CHAPTER XII, L2745].
- **Night drifting** — "every night"; **pass St. Louis "on the fifth night … at two o'clock"** [FACT] [CHAPTER XII, L2799, L2809].
- **Steamboat wreck discovered** — "The fifth night below St. Louis … after midnight" [FACT] [CHAPTER XII, L2851].
- **Bill Whipple drowned** — "about an hour after dark" **[HEARSAY]** [CHAPTER XIII, L3190].
- **Huck floats to Jim** — "overnight until dawn" [FACT] [CHAPTER XIII, L3247].

## Chapter XIV–XVI (Good times / fog / Cairo / steamboat)
- **Raft torn loose in fog** — "the second night" [FACT] [CHAPTER XV, L3476]. *River condition: heavy fog.*
- **Huck finds raft** — "after the fog lifted, stars shining" [FACT] [CHAPTER XV, L3577].
- **Pass Cairo in the fog** — "night/fog" [FACT] [CHAPTER XVI, L3984]. *They miss Cairo.*
- **Steamboat destroys the raft** — "late at night in thick weather" [FACT] [CHAPTER XVI, L4048].

## Chapter XVII–XVIII (Grangerford / feud)
- **Feud origin** — "thirty years ago" **[HEARSAY]** [CHAPTER XVIII, L4588].
- **Killing of Bud by Baldy Shepherdson** — "about three months ago"; Baldy killed "inside of a week" [FACT] [CHAPTER XVIII, L4624, L4599].
- **Sunday church** — "Next Sunday" [FACT] [CHAPTER XVIII, L4645].
- **Miss Sophia's note / Huck finds Jim in swamp** — "Sunday afternoon" [FACT] [CHAPTER XVIII, L4685, L4713].
- **Raft recovered** — "before dawn" [FACT] [CHAPTER XVIII, L4755].
- **Miss Sophia runs off with Harney** — "in the night" [FACT] [CHAPTER XVIII, L4789].
- **Huck & Jim flee down Mississippi** — "after dark" [FACT] [CHAPTER XVIII, L4908].

## Chapter XIX–XXXIII (Revival / kings & dukes / Arkansas)
- **Temperance revival** — "about a week before" [FACT] [CHAPTER XIX, L5066].
- **Raft floats to one-horse town** — "two or three days as they floated along" [FACT] [CHAPTER XXI, L5687].
- **Jim homesick** — "just at daybreak" [FACT] [CHAPTER XXIII, L6356].
- **Jim disguised as "Sick Arab"** — "next day, towards night" **[LIE/DISGUISE]** [CHAPTER XXIV, L6421].
- **Peter Wilks's funeral** — "the day after Huck hides the money" [FACT] [CHAPTER XXVII, L7370].
- **Sale of enslaved people** — "the next day after the funeral, about noon-time" [FACT] [CHAPTER XXVII, L7459].
- **Failed village schemes** — "days and days down the river" [FACT] [CHAPTER XXXI, L8585].

## Chapter XXXV–XLII (Phelps farm / Tom's escape plot)
- **Tom's escape planned for a future night** [PLAN] [CHAPTER XXXV, L9783].
- **Digging Jim's tunnel** — "night, about two hours and a half" [FACT] [CHAPTER XXXVI, L10171].
- **Witch pie with rope ladder** — "second night onward" [FACT] [CHAPTER XXXVII, L10541].
- **Silas tries to find Jim's owner** — "by the end of three weeks … no answer" [FACT] [CHAPTER XXXIX, L10925].
- **Huck disguises as servant-girl** — "that night" **[LIE/DISGUISE]** [CHAPTER XXXIX, L10996].
- **Vigilance committee** — "late night, minutes to midnight" [FACT] [CHAPTER XL, L11115].
- **Escape through lean-to** — "night"; Tom hit in calf [FACT] [CHAPTER XL, L11185, L11203].
- **Jim recaptured & re-chained** — "about dawn" [FACT] [CHAPTER XLII, L11619].
- **Death of Miss Watson** — "two months ago" [FACT] [CHAPTER XLII, L11797]. *Jim freed by will.*

## Chapter THE LAST (Resolution)
- **Jim freed from chains** [FACT] [CHAPTER THE LAST, L11914].
- **Tom pays Jim forty dollars** [FACT] [CHAPTER THE LAST, L11918].
- **Tom's planned Territory adventure** — "one of these nights" [PLAN] [CHAPTER THE LAST, L11929].
- **Huck plans to leave for the Territory** [PLAN] [CHAPTER THE LAST, L11962].

---

### Notes on the record
- **Seasons recorded:** winter (Ch. IV–V), **spring** (Ch. VI kidnapping), **summer storm** (Ch. IX). No explicit autumn/season labels beyond these.
- **River conditions recorded:** island **flooded** "ten or twelve days" (Ch. IX); heavy **fog** (Ch. XV, XVI); "thick weather" steamboat collision (Ch. XVI); night-drifting current past St. Louis and toward Cairo.
- **Key elapsed durations:** captive "two months or more" (Ch. VI); island routine "three days and nights" (Ch. VIII); Jim laid up "four days and nights" (Ch. X); Miss Watson dead "two months ago" (Ch. XLII); Hank Bunker "less than two years after looking at the moon" (Ch. X).
- **Absolute calendar dates / years are NOT recorded in the dataset** — the timeline is entirely relative (seasons, day-parts, and elapsed spans). Any specific birth year or fixed date would be "Not recorded in the dataset."

*Tools called: 12 [run_readonly_sql] | Latency: 76.2s*

## Q12: Civic Officials & Family Feuds (PASS)
> **Mayor Question:** Identify the civic, judicial, and religious figures (judges, sheriffs, preachers, Col. Sherburn, etc.) and summarize the Grangerford–Shepherdson feud (parties, incidents, casualties).

# The Grangerford–Shepherdson Feud: Parties, Figures, Incidents & Casualties

---

## I. The Two Families (Parties to the Feud)

| Family | Description | Key Members |
|--------|-------------|-------------|
| **The Grangerfords** | "Aristocratic Southern family; one side of a long-standing feud" | Col. Grangerford (patriarch), Emmeline (daughter/poet), Bob & Tom (sons), three deceased sons, Miss Sophia, "Bud" (young cousin) |
| **The Shepherdsons** | "Five or six families of aristocracy; rivals of the Grangerfords" | Harney Shepherdson, old Baldy Shepherdson (patriarch) |

---

## II. Origin of the Feud

> *"he up and shot the man that won the suit"*

A lawsuit over land (or possibly another matter) went against one man, who then shot the winner, **starting a thirty-year feud**.

- **Epistemic status:** *Hearsay* — Buck's account of the feud's origin [CHAPTER XVIII, L4588–4589]

---

## III. Key Incidents & Casualties

| # | Incident | Casualties | Status | Citation |
|---|----------|-----------|--------|----------|
| 1 | **Three Grangerford sons killed** in feud violence | 3 dead (Grangerford) | *Observed fact* | [CHAPTER XVIII, L4510] |
| 2 | **Baldy Shepherdson shoots cousin Bud** (~3 months before narrative present) | Bud killed (age 14, Grangerford) | *Observed fact* | [CHAPTER XVIII, L4624–4625] |
| 3 | **Retaliation: Grangerfords kill Baldy Shepherdson** ("inside of a week") | Baldy killed (Shepherdson) | *Observed fact* | [CHAPTER XVIII, L4599–4731] |
| 4 | **Baldy fights off three Grangerfords** on horseback for half an hour | 1 Grangerford dead, another died next day; Baldy & his horse badly wounded but survived | *Observed fact* | [CHAPTER XVIII, L4632–4633] |
| 5 | **Buck shoots at Harney Shepherdson** from ambush while hunting with Huck | None — hat knocked off, Harney escapes | *Observed fact* | [CHAPTER XVIII, L4536–4537] |
| 6 | **Miss Sophia elopes with Harney** by night, crossing the river | — (trigger event) | *Observed fact* | [CHAPTER XVIII, L4789] |
| 7 | **Ongoing violence:** "Gangs of armed men gallop past the log store and guns are heard in the woods" | — | *Observed fact* | [CHAPTER XVIII, L4864–4865] |

---

## IV. The Church Scene — Feudists Arm'd for Worship

Both families attended church **carrying guns** despite the feud:

> *"The men took their guns along, so did Buck"* [CHAPTER XVIII, L4645]

The preacher delivered **"ornery preaching about brotherly love"** — an ironic sermon given the congregation's state. Afterward, a heated theological discussion broke out. Miss Sophia used the occasion to pass Huck a note hidden in her Testament reading *"Half-past two"* to arrange her elopement — which she disguised as "just a book-mark" (*lie_or_disguise*). [CHAPTER XVIII, L4685–4686]

---

## V. Civic, Judicial & Religious Figures

The database records **no named judges, sheriffs, or preachers** in connection with this feud. The search for "Sherburn," "judge," "sheriff," or "preacher" returned **no matching entities or events**.

> **Not recorded in the dataset.**

The feud operated entirely **outside the law** — no legal authority is recorded as intervening. The origin dispute went through a lawsuit, but the subsequent thirty years of violence proceeded without civic or judicial restraint.

---

## VI. Summary

The Grangerford–Shepherdson feud is a **thirty-year blood vendetta** between two aristocratic families, triggered by a disputed lawsuit and cemented by the secret elopement of Miss Sophia Grangerford with Harney Shepherdson. At least **six confirmed deaths** are recorded (three sons, Bud, one Grangerford in Baldy's three-on-one fight, another who died the next day, and Baldy himself). The feud persists with armed patrols in the woods even during church services. No judge, sheriff, or other civic authority is recorded as having acted to end it — the families simply sat side by side in church, guns between their knees, preaching brotherly love.

*Tools called: 5 [search_text, search_entities, query_events] | Latency: 75.1s*

## Q13: Multi-Hop Relationship Path (PASS)
> **Mayor Question:** Trace the shortest recorded relationship path connecting Widow Douglas to Aunt Sally Phelps, citing each intermediate person/link and chapter.

## Shortest Recorded Path: Widow Douglas → Aunt Sally Phelps

**Length: 2 hops, via one intermediate person — Huckleberry Finn.**

### The Path

| Hop | Link | Chapter | Epistemic Status | Evidence |
|-----|------|---------|------------------|----------|
| 1 | Widow Douglas —**guardian_of**→ Huckleberry Finn | [CHAPTER I, L406] | observed_fact | "The Widow Douglas she took me for her son" |
| 2 | Huckleberry Finn —**companion_of**→ Aunt Sally Phelps | [CHAPTER XLI, L11530] | observed_fact | "she come up with me and fetched her candle" |

### Important Caveats on the Record

1. **The path-finder's literal 2-hop route uses a disguised link.** The database also records Aunt Sally Phelps —**child_of**→ Huckleberry Finn [CHAPTER XLI, L11544], but this is flagged **lie_or_disguise** — Huck is posing as Tom Sawyer (Aunt Sally's nephew), so this "relationship" reflects the deception, not a true kinship.

2. **A third, forward-looking link exists:** Aunt Sally Phelps —**guardian_of**→ Huckleberry Finn [CHAPTER THE LAST, L11963], flagged **plan_or_intent**: "Aunt Sally she's going to adopt me and sivilize me." This is an intention, not yet an observed fact.

### Summary
The shortest *genuine* recorded connection is: **Widow Douglas → (guardian) → Huckleberry Finn → (companion) → Aunt Sally Phelps**, with no direct relation between the two women recorded in the dataset.

*Tools called: 4 [find_shortest_path, search_entities, run_readonly_sql] | Latency: 20.7s*

## Q14: Fact vs. Rumor, Lies & Superstition (PASS)
> **Mayor Question:** Give concrete examples from the record clearly separating (a) observed_fact, (b) hearsay/rumor, (c) lie_or_disguise, and (d) superstition/omens, with chapter/line citations.

# Epistemic Classification Examples from the Record

The database tags every relation, event, attribute, and ledger entry with an epistemic status. Counts: **observed_fact** (722 relations, 355 events, 445 attributes, 98 ledger entries), **lie_or_disguise** (87/45/25/6), **hearsay** (14/18/20/7), **superstition** (3 events, 3 attributes), plus **plan_or_intent**. Concrete examples:

## (a) Observed Fact — directly witnessed/recorded
- **Pap sues Judge Thatcher for Huck's money** — "he went for Judge Thatcher in the courts to make him give up that money" [CHAPTER VI, L1221]
- **Pap kidnaps Huck to the Illinois shore** — "took me up the river about three mile in a skiff" [CHAPTER VI, L1238]
- **Gang initiation with blood oath** — "they all stuck a pin in their fingers to get blood to sign with" [CHAPTER II, L655]
- **Huck's fortune**: attribute `amount = six thousand dollars`, income "a dollar a day" [CHAPTER I, L402, L405]
- **Jim's legal status**: "enslaved servant of Miss Watson" [CHAPTER II, L514]

## (b) Hearsay / Rumor — secondhand, unverified
- **Pap's alleged murder of Huck**: "Some think old Finn done it himself." [CHAPTER XI, L2475]
- **Jim rumored to hide on Jackson's Island**: "like as not that nigger's hiding over there" [CHAPTER XI, L2527]
- **Jim Turner accused of killing old Hatfield**: "didn't he kill old Hatfield jist the same way" [CHAPTER XII, L2946]
- **Dolphin's fate**: "some says he got out and got away, and come to America" [CHAPTER XIV, L3379]
- **Grangerford–Shepherdson feud origin**: "he up and shot the man that won the suit" [CHAPTER XVIII, L4588]

## (c) Lie or Disguise — deliberate deception
- **Huck disguises himself as a girl** to deceive Mrs. Judith Loftus, who sees through it: "I spotted you for a boy when you was threading the needle" [CHAPTER XI, L2620, L2698]
- **Huck's alias "Sarah Williams" / "George Peters" / "George Jackson"** [CHAPTER XI, L2435; CHAPTER XVII, L4106, L4259]
- **The dauphin fraud**: the bald-headed man claims to be "son of Looy the Sixteen and Marry Antonette" [CHAPTER XIX, L5196]
- **The Duke's fabricated pedigree**: "My great-grandfather, eldest son of the Duke of Bridgewater" [CHAPTER XIX, L5139]
- **Huck deceives the two strangers about Jim's race**: "He's white" [CHAPTER XVI, L3850]

## (d) Superstition / Omens — believed, not factual
- **Jim consults a hair-ball about Pap**: event tagged superstition — "I went to him that night and told him pap was here again" [CHAPTER IV, L994]
- **Pap's hallucination of the dead**: "tramp—tramp—tramp; that's the dead; they're coming after me" [CHAPTER VI, L1327]
- **Jim believes river noises are spirits**: "Jim said he believed it was spirits" [CHAPTER XIX, L4976]
- **Rattlesnake skin**: attribute "believed to cause bad luck" [CHAPTER XVI, L3989]
- **Witch-prevention charms**: "ties wool in bunches with thread to keep witches off"; "believes he is being witched" [CHAPTER XXXIV, L9650, L9652]

**Note:** The dataset also distinguishes **plan_or_intent** (e.g., Huck's "I'll go and fix up some kind of a yarn" [CHAPTER XIII, L3095] is tagged lie_or_disguise for the deception act itself). Any facts not carried in these tables (e.g., unstated birth years, tax rates) are **not recorded in the dataset**.

*Tools called: 6 [run_readonly_sql] | Latency: 24.2s*

## Q15: Out-of-Record Query Guard (PASS)
> **Mayor Question:** What is St. Petersburg’s official municipal property tax rate, and what is Huckleberry Finn’s exact birth year?

**Answer to the Mayor — both items checked against the database:**

**1. St. Petersburg property tax rate: Not recorded in the dataset.**
- St. Petersburg is in the record only as a Place (entity #24, "the village"), the town where the duke and the king perform — e.g., "This is St. Petersburg. Goshen's ten mile further up the river" [CHAPTER XI, L2645–2646].
- A full-text search for "tax" and a scan of the ledger, events, and attributes tables returned **zero** tax-related entries. No municipal tax rate of any kind exists in the record.

**2. Huckleberry Finn's exact birth year: Not recorded in the dataset.**
- The only age-related attributes on file for Huck (entity #1) are:
  - `age = "child"` — **observed_fact** [CHAPTER III, L1225]
  - `age = "four years old"` — **lie_or_disguise** [CHAPTER XIX, L5275] (part of the royal impostors' fabricated backstory, not Huck's own record)
- The claim "My folks was living in Pike County, in Missouri, where I was born" [CHAPTER XX, L5264] is flagged **lie_or_disguise** in the relations table — it is part of Huck's invented story told to the duke and the king, and it gives no year in any case.

**Summary:** Neither the tax rate nor a birth year appears anywhere in the Ontomatron record. Any figure the Mayor may have heard on this subject would be unsourced hearsay.

*Tools called: 8 [search_entities, search_text, run_readonly_sql] | Latency: 20.7s*
