/**
 * Base Municipal/Narrative System-of-Record Ontology Package (O_base).
 * Used as the validated anchor ontology for SCION conservative fusion.
 */

export const BASE_ONTOLOGY = {
  name: 'ontomatron_municipal_narrative_base_v1',
  entity_types: [
    { label: 'Person', description: 'A human individual (named or unnamed role holder) in the record.', parent_label: null },
    { label: 'AliasOrPersona', description: 'A false identity, disguise, stage name, or invented persona used by a person.', parent_label: null },
    { label: 'Place', description: 'A geographic location: town, island, farm, river, state, house, cabin, wreck, or landmark.', parent_label: null },
    { label: 'Organization', description: 'A formal or informal group: gang, family, household, committee, court, church, troupe, or mob.', parent_label: null },
    { label: 'VesselOrVehicle', description: 'A raft, skiff, canoe, steamboat, flatboat, ferry, or other transport craft.', parent_label: null },
    { label: 'ObjectOrArtifact', description: 'A notable physical item, weapon, letter, bag of gold, trunk, tool, or evidence object.', parent_label: null },
    { label: 'FinancialAsset', description: 'Money, estate, trust fund, bounty, sale price, debt, ticket receipts, or property value.', parent_label: null },
    { label: 'TimeReference', description: 'A temporal anchor, season, time of day, elapsed duration, or relative date expression.', parent_label: null },
    { label: 'ClaimOrRumor', description: 'A town rumor, superstition, omen, accusation, tall tale, or contested belief.', parent_label: null },
  ],
  relation_types: [
    // Family, household, custody, legal status
    { label: 'parent_of', domain: 'Person', range: 'Person', inverse_label: 'child_of', description: 'Biological or adoptive parent relationship.' },
    { label: 'child_of', domain: 'Person', range: 'Person', inverse_label: 'parent_of', description: 'Child of a parent.' },
    { label: 'relative_of', domain: 'Person', range: 'Person', inverse_label: 'relative_of', description: 'Sibling, aunt, uncle, cousin, or spouse.' },
    { label: 'guardian_of', domain: 'Person', range: 'Person', description: 'Holds custody, legal guardianship, or caretaker responsibility.' },
    { label: 'enslaved_by', domain: 'Person', range: 'Person', description: 'Legally claimed as enslaved property by another person.' },
    { label: 'freed_by', domain: 'Person', range: 'Person', description: 'Manumitted or legally freed by another person.' },
    // Geography & movement
    { label: 'located_in', domain: 'Place', range: 'Place', description: 'Spatial containment (e.g., town in state, cabin in woods).' },
    { label: 'resides_at', domain: 'Person', range: 'Place', description: 'Lives or stays at a place.' },
    { label: 'traveled_to', domain: 'Person', range: 'Place', description: 'Journeys or arrives at a place.' },
    { label: 'upstream_of', domain: 'Place', range: 'Place', description: 'Positioned upriver relative to another place.' },
    { label: 'downstream_of', domain: 'Place', range: 'Place', description: 'Positioned downriver relative to another place.' },
    // Identity & social network
    { label: 'uses_alias', domain: 'Person', range: 'AliasOrPersona', description: 'Adopts a false identity, disguise, or persona.' },
    { label: 'impersonates', domain: 'Person', range: 'Person', description: 'Pretends to be another real or specific person.' },
    { label: 'member_of', domain: 'Person', range: 'Organization', description: 'Belongs to a family, gang, household, troupe, or civic group.' },
    { label: 'companion_of', domain: 'Person', range: 'Person', inverse_label: 'companion_of', description: 'Travels or cooperates closely with another person.' },
    { label: 'enemy_of', domain: 'Person', range: 'Person', inverse_label: 'enemy_of', description: 'Active hostility, threat, or rivalry.' },
    { label: 'feuds_with', domain: 'Organization', range: 'Organization', inverse_label: 'feuds_with', description: 'Ongoing armed or vendetta conflict between families or factions.' },
    { label: 'holds_office_in', domain: 'Person', range: 'Organization', description: 'Serves as judge, sheriff, preacher, leader, or official.' },
    // Property, finance, crime & deception
    { label: 'owns', domain: 'Person', range: 'ObjectOrArtifact', description: 'Possesses or owns a notable object, weapon, or vessel.' },
    { label: 'holds_trust_for', domain: 'Person', range: 'FinancialAsset', description: 'Administers or holds money/estate in trust for another.' },
    { label: 'owes_to', domain: 'Person', range: 'Person', description: 'Financial or moral debt obligation.' },
    { label: 'posted_bounty_for', domain: 'Organization', range: 'Person', description: 'Offers a reward/bounty for capture of a person.' },
    { label: 'sold_to', domain: 'Person', range: 'Person', description: 'Transferred or sold a person or property to another party.' },
    { label: 'defrauds', domain: 'Person', range: 'Person', description: 'Swindles, steals from, or runs a confidence scheme against.' },
    { label: 'accuses', domain: 'Person', range: 'Person', description: 'Blames or formally accuses someone of a crime or wrongdoing.' },
    { label: 'deceives', domain: 'Person', range: 'Person', description: 'Lies to or fools another person.' },
  ],
  event_types: [
    {
      label: 'CrimeOrViolence',
      description: 'Murder, staged murder, assault, theft, robbery, kidnapping, shooting, lynch attempt, or threat of violence.',
      triggers: ['murder', 'kill', 'shoot', 'steal', 'rob', 'kidnap', 'beat', 'whip', 'arrest', 'attack', 'mob'],
      roles: [
        { role: 'Perpetrator', description: 'Person committing the crime or violence.', required: false },
        { role: 'Victim', description: 'Person harmed, stolen from, or targeted.', required: false },
        { role: 'Witness', description: 'Observer or discoverer.', required: false },
        { role: 'Location', description: 'Where the incident occurred.', required: false },
        { role: 'Instrument', description: 'Weapon or object used.', required: false },
      ],
    },
    {
      label: 'FraudOrScam',
      description: 'Confidence schemes, fake inheritances, theatrical cons, forged documents, camp-meeting scams.',
      triggers: ['swindle', 'cheat', 'scam', 'fraud', 'con', 'pretend', 'counterfeit', 'forged', 'show', 'sell'],
      roles: [
        { role: 'Perpetrator', description: 'Con artist or deceiver.', required: false },
        { role: 'Victim', description: 'Target or defrauded party.', required: false },
        { role: 'Proceeds', description: 'Money or property gained.', required: false },
        { role: 'Location', description: 'Town or venue.', required: false },
      ],
    },
    {
      label: 'EscapeOrFlight',
      description: 'Running away, faking death, breaking out of captivity, fleeing pursuers.',
      triggers: ['escape', 'run away', 'flee', 'light out', 'slip off', 'break out', 'hide'],
      roles: [
        { role: 'Escapee', description: 'Person fleeing or escaping.', required: false },
        { role: 'CaptorOrPursuer', description: 'Person being fled from.', required: false },
        { role: 'Helper', description: 'Accomplice assisting escape.', required: false },
        { role: 'Origin', description: 'Place escaped from.', required: false },
        { role: 'Destination', description: 'Where they head.', required: false },
      ],
    },
    {
      label: 'JourneyOrStop',
      description: 'River travel, boarding a vessel, landing at a town/island/farm, setting camp, departing.',
      triggers: ['drift', 'paddle', 'row', 'float', 'land', 'arrive', 'depart', 'travel', 'camp', 'board'],
      roles: [
        { role: 'Traveler', description: 'Person moving.', required: false },
        { role: 'Vessel', description: 'Raft, canoe, skiff, steamboat, etc.', required: false },
        { role: 'Origin', description: 'Departure point.', required: false },
        { role: 'Destination', description: 'Arrival or stop point.', required: false },
      ],
    },
    {
      label: 'FinancialTransaction',
      description: 'Trust deposit, payment, bounty offer, sale, inheritance division, gift, or theft of funds.',
      triggers: ['pay', 'buy', 'sell', 'reward', 'bounty', 'interest', 'estate', 'gold', 'dollar', 'trust', 'give'],
      roles: [
        { role: 'Payer', description: 'Source of money or asset.', required: false },
        { role: 'Payee', description: 'Recipient of money or asset.', required: false },
        { role: 'Asset', description: 'Amount or property transferred.', required: false },
        { role: 'Location', description: 'Where transaction happens.', required: false },
      ],
    },
    {
      label: 'CustodyOrLegalAction',
      description: 'Court rulings, guardianship claims, wills, manumission, arrest warrants, capture, or legal disputes.',
      triggers: ['judge', 'court', 'law', 'custody', 'will', 'free', 'adopt', 'sheriff', 'capture', 'jail'],
      roles: [
        { role: 'Authority', description: 'Judge, sheriff, lawyer, or official.', required: false },
        { role: 'Subject', description: 'Person affected by legal action.', required: false },
        { role: 'Claimant', description: 'Party initiating claim or suit.', required: false },
        { role: 'Location', description: 'Jurisdiction or venue.', required: false },
      ],
    },
    {
      label: 'FeudOrConflict',
      description: 'Armed confrontation, family feud skirmish, elopement triggering retaliation, duel, or standoff.',
      triggers: ['feud', 'fight', 'ambush', 'revenge', 'quarrel', 'standoff', 'shootout'],
      roles: [
        { role: 'FactionA', description: 'First party or family.', required: false },
        { role: 'FactionB', description: 'Opposing party or family.', required: false },
        { role: 'Casualty', description: 'Killed or wounded party.', required: false },
        { role: 'Location', description: 'Where confrontation occurs.', required: false },
      ],
    },
    {
      label: 'DeathOrDiscovery',
      description: 'Death of a person, finding a corpse, identifying a body, or learning of a past death.',
      triggers: ['dead', 'die', 'corpse', 'body', 'drown', 'bury', 'funeral', 'coffin', 'found dead'],
      roles: [
        { role: 'Deceased', description: 'Person who died.', required: false },
        { role: 'Discoverer', description: 'Person who finds or reports the body.', required: false },
        { role: 'Cause', description: 'Stated or observed cause of death.', required: false },
        { role: 'Location', description: 'Where body or death occurred.', required: false },
      ],
    },
    {
      label: 'DeceptionOrDisguise',
      description: 'Assuming a false name, cross-dressing, inventing a backstory, pretending to be sick/deaf/royal.',
      triggers: ['disguise', 'pretend', 'lie', 'name', 'dress up', 'fool', 'story', 'alias', 'swear'],
      roles: [
        { role: 'Deceiver', description: 'Person practicing deception.', required: false },
        { role: 'PersonaUsed', description: 'False name or role assumed.', required: false },
        { role: 'Target', description: 'Person deceived.', required: false },
        { role: 'Location', description: 'Where deception occurred.', required: false },
      ],
    },
    {
      label: 'CivicOrReligiousGathering',
      description: 'Town meeting, revival/camp meeting, circus, funeral, auction, trial, church service, or party.',
      triggers: ['meeting', 'church', 'funeral', 'auction', 'circus', 'revival', 'crowd', 'trial', 'show'],
      roles: [
        { role: 'Organizer', description: 'Leader, preacher, auctioneer, or host.', required: false },
        { role: 'Participants', description: 'Attendees or town crowd.', required: false },
        { role: 'Location', description: 'Venue or town.', required: false },
      ],
    },
    {
      label: 'SocialAgreement',
      description: 'Oaths, gang formation, pacts, promises, deals, alliances, or bargains.',
      triggers: ['swear', 'oath', 'promise', 'agree', 'bargain', 'pact', 'join', 'deal', 'secret'],
      roles: [
        { role: 'Party', description: 'Participant agreeing.', required: false },
        { role: 'Counterparty', description: 'Other party to the agreement.', required: false },
        { role: 'Terms', description: 'Conditions or subject of agreement.', required: false },
      ],
    },
  ],
};
