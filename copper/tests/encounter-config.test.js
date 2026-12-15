// Test encounter config structure and scaling logic
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const H = require('./harness.js');

function testEncounterConfigStructure() {
  const h = H.load({ seed: 100 });
  const CD = h.CD;
  const config = CD.encounterConfig;

  // Test 1: Badge tiers exist and have valid level ranges
  console.log('Testing badge tier configuration...');
  const tiers = ['TIER_1', 'TIER_2', 'TIER_3', 'TIER_4', 'TIER_5', 'TIER_6', 'TIER_7', 'TIER_8', 'TIER_9', 'TIER_10'];
  tiers.forEach(tierName => {
    const tier = config.BADGE_TIERS[tierName];
    assert(tier, `Badge tier ${tierName} should exist`);
    assert(tier.minLevel < tier.maxLevel, `${tierName}: minLevel (${tier.minLevel}) should be < maxLevel (${tier.maxLevel})`);
  });

  // Test 2: Encounter tables exist and have valid species
  console.log('Testing encounter table structure...');
  assert.strictEqual(config.ENCOUNTER_TABLES.ELITE_FOUR, undefined, 'ELITE_FOUR should be renamed to GRAND_TERMINUS');
  const tables = [
    'ROUTE_1_GRASS',
    'COAL_HARBOR_YARD',
    'MID_GAME_GRASS',
    'MOUNTAIN_TRAILS',
    'CAVE_DUNGEONS',
    'LATE_GAME',
    'GRAND_TERMINUS',
  ];
  tables.forEach(tableName => {
    const table = config.ENCOUNTER_TABLES[tableName];
    assert(table, `Encounter table ${tableName} should exist`);
    assert(Array.isArray(table), `${tableName} should be an array`);
    const seenSpecies = new Set();
    table.forEach((slot, i) => {
      assert(slot.species >= 1, `${tableName}[${i}]: species ID should be >= 1`);
      assert(CD.species.get(slot.species), `${tableName}[${i}]: species ID ${slot.species} should be registered in CD.species`);
      assert(!seenSpecies.has(slot.species), `${tableName}[${i}]: duplicate species ID ${slot.species}`);
      seenSpecies.add(slot.species);
      assert(slot.minLevel <= slot.maxLevel, `${tableName}[${i}]: minLevel (${slot.minLevel}) should be <= maxLevel (${slot.maxLevel})`);
      assert(slot.weight > 0, `${tableName}[${i}]: weight (${slot.weight}) should be > 0`);
    });
  });

  // Test 3: Trainer classes exist with valid properties
  console.log('Testing trainer class configuration...');
  const classes = ['YOUNGSTER', 'LASS', 'RAIL_FAN', 'DECKHAND', 'DOCKHAND', 'STATIONMASTER', 'COORDINATOR', 'SCIENTIST', 'LEADER'];
  classes.forEach(className => {
    const cls = config.TRAINER_CLASSES[className];
    assert(cls, `Trainer class ${className} should exist`);
    assert(cls.theme, `${className}: should have theme`);
    assert(cls.prizeBase >= 10, `${className}: prizeBase (${cls.prizeBase}) should be >= 10`);
    assert(cls.partySize > 0, `${className}: partySize (${cls.partySize}) should be > 0`);
  });

  // Test 4: Encounter rates are valid (0-256)
  console.log('Testing encounter rate configuration...');
  const rates = ['grass', 'road', 'cave', 'darkCave', 'water', 'yard', 'building'];
  rates.forEach(rateType => {
    const rate = config.ENCOUNTER_RATES[rateType];
    assert(rate >= 0 && rate <= 256, `Encounter rate ${rateType}: ${rate} should be 0-256`);
  });

  // Test 5: Prize scaling math
  console.log('Testing prize scaling calculation...');
  const scaled1 = config.calculatePrize(16, 0, config.PRIZE_SCALING);
  assert.strictEqual(scaled1, 16, 'Prize should be base when badge count is 0');
  const scaled2 = config.calculatePrize(16, 1, config.PRIZE_SCALING);
  assert(scaled2 > 16, 'Prize should increase with badges');
  const scaledMax = config.calculatePrize(500, 10, config.PRIZE_SCALING);
  assert.strictEqual(scaledMax, 500, 'Prize should cap at maxPrize');

  // Test 6: Level scaling
  // scaleSpeciesByTier accepts a slot in either shape and always returns the
  // tuple [species, minLevel, maxLevel, weight]. ENCOUNTER_TABLES holds the
  // object shape; the function also reads the tuple shape. Both shapes are
  // checked on every field, so a broken branch for either one, or a field
  // read from the wrong place, fails here instead of passing quietly.
  console.log('Testing level scaling...');
  // The game runs in its own VM context, so its arrays have another realm's
  // prototype; copy them into this realm before a deep comparison.
  const plainSlots = slots => slots.map(slot => Array.from(slot));
  const objectSlots = [
    { species: 10, minLevel: 2, maxLevel: 4, weight: 32 },
    { species: 58, minLevel: 3, maxLevel: 5, weight: 28 },
  ];
  const tupleSlots = [
    [10, 2, 4, 32],
    [58, 3, 5, 28],
  ];
  // Badge tier 2 adds (2 - 1) * 3 = 3 levels.
  const expected = [
    [10, 5, 7, 32],
    [58, 6, 8, 28],
  ];
  [['object', objectSlots], ['tuple', tupleSlots]].forEach(([shape, slots]) => {
    const scaledTable = config.scaleSpeciesByTier([{ name: shape, slots }], 2, config.BADGE_TIERS.TIER_2);
    assert.strictEqual(scaledTable.length, 1, `${shape}: should return one table per input table`);
    assert.strictEqual(scaledTable[0].name, shape, `${shape}: other table fields should be kept`);
    assert.deepStrictEqual(plainSlots(scaledTable[0].slots), expected,
      `${shape}: slots should scale to [species, min + 3, max + 3, weight]`);
  });

  // The real tables are in the object shape, so scaling one must keep every
  // species and weight and shift every level range by the tier offset.
  const route1 = config.ENCOUNTER_TABLES.ROUTE_1_GRASS;
  const scaledRoute1 = config.scaleSpeciesByTier([{ slots: route1 }], 2, config.BADGE_TIERS.TIER_2)[0].slots;
  assert.strictEqual(scaledRoute1.length, route1.length, 'ROUTE_1_GRASS: should keep every slot');
  route1.forEach((slot, i) => {
    assert.deepStrictEqual(Array.from(scaledRoute1[i]),
      [slot.species, Math.max(1, slot.minLevel + 3), Math.min(100, slot.maxLevel + 3), slot.weight],
      `ROUTE_1_GRASS[${i}]: should keep species and weight and shift levels by 3`);
  });

  // Test 7: Party scaling
  console.log('Testing party scaling...');
  const party = [[10, 4], [58, 4]];
  const scaledParty = config.buildScaledParty(party, 2, 10);
  assert.strictEqual(scaledParty[0][1], 8, 'Party levels should scale (4 + 2*2 = 8)');
  assert.strictEqual(scaledParty[1][1], 8, 'All party members should scale equally');

  // Test 8: Map encounters configuration exists and points to valid ENCOUNTER_TABLES
  console.log('Testing map encounter assignments...');
  const knownTables = new Set(Object.values(config.ENCOUNTER_TABLES));
  const maps = ['Route1', 'CoalHarbor', 'Route5', 'Route10', 'MysteryCave', 'SummitSwitchbacks'];
  maps.forEach(mapName => {
    const mapEncounters = config.MAP_ENCOUNTERS[mapName];
    assert(mapEncounters, `Map ${mapName} should have encounter config`);
    Object.entries(mapEncounters).forEach(([env, envConfig]) => {
      assert(envConfig.table, `${mapName}.${env} should have table reference`);
      assert(knownTables.has(envConfig.table), `${mapName}.${env} should point to an existing table in ENCOUNTER_TABLES`);
      assert(envConfig.rate >= 0 && envConfig.rate <= 256, `${mapName}.${env} should have valid encounter rate`);
    });
  });

  // Test 9: validateConfig accepts valid config and rejects invalid species IDs and missing table refs
  console.log('Testing validateConfig...');
  assert.strictEqual(typeof config.validateConfig, 'function', 'validateConfig should be exported on CD.encounterConfig');
  assert.strictEqual(config.validateConfig(), true, 'validateConfig should return true for valid config');

  const sampleSlot = config.ENCOUNTER_TABLES.LATE_GAME[0];
  const originalSpecies = sampleSlot.species;
  const originalSummitTable = config.MAP_ENCOUNTERS.SummitSwitchbacks.darkCave.table;
  const originalSummitRate = config.MAP_ENCOUNTERS.SummitSwitchbacks.darkCave.rate;
  const origConsoleError = h.ctx.console.error;
  try {
    h.ctx.console.error = () => {};
    [0, -1, 152, 203, 248].forEach(badId => {
      sampleSlot.species = badId;
      assert.strictEqual(
        config.validateConfig(),
        false,
        `validateConfig should reject invalid species ID ${badId}`
      );
    });
    sampleSlot.species = originalSpecies;

    // Missing or unregistered MAP_ENCOUNTERS table references must be rejected
    config.MAP_ENCOUNTERS.SummitSwitchbacks.darkCave.table = undefined;
    assert.strictEqual(
      config.validateConfig(),
      false,
      'validateConfig should reject undefined MAP_ENCOUNTERS table reference'
    );
    config.MAP_ENCOUNTERS.SummitSwitchbacks.darkCave.table = [];
    assert.strictEqual(
      config.validateConfig(),
      false,
      'validateConfig should reject unregistered MAP_ENCOUNTERS table reference'
    );
    config.MAP_ENCOUNTERS.SummitSwitchbacks.darkCave.table = originalSummitTable;

    // Invalid MAP_ENCOUNTERS rates must be rejected
    [-1, 257, Number.NaN, undefined].forEach(badRate => {
      config.MAP_ENCOUNTERS.SummitSwitchbacks.darkCave.rate = badRate;
      assert.strictEqual(
        config.validateConfig(),
        false,
        `validateConfig should reject invalid MAP_ENCOUNTERS rate ${badRate}`
      );
    });
    config.MAP_ENCOUNTERS.SummitSwitchbacks.darkCave.rate = originalSummitRate;

    // Fallback check when CD.species is unavailable in an isolated load
    const originalSpeciesRegistry = CD.species;
    try {
      CD.species = undefined;
      sampleSlot.species = originalSpecies;
      assert.strictEqual(
        config.validateConfig(),
        true,
        'validateConfig should pass with valid positive species IDs when CD.species is unavailable'
      );
      sampleSlot.species = 0;
      assert.strictEqual(
        config.validateConfig(),
        false,
        'validateConfig should reject species ID < 1 when CD.species is unavailable'
      );
    } finally {
      CD.species = originalSpeciesRegistry;
    }
  } finally {
    sampleSlot.species = originalSpecies;
    config.MAP_ENCOUNTERS.SummitSwitchbacks.darkCave.table = originalSummitTable;
    config.MAP_ENCOUNTERS.SummitSwitchbacks.darkCave.rate = originalSummitRate;
    h.ctx.console.error = origConsoleError;
  }
  assert.strictEqual(config.validateConfig(), true, 'validateConfig should pass after restoring valid config');

  // Test 10: CD.train.make succeeds for every encounter slot across all maps and tables
  console.log('Testing CD.train.make across all map and table encounter slots...');
  assert(CD.world.maps.Route6 && CD.world.maps.Route6.encounters, 'Route6 should have encounters');
  assert(CD.world.maps.Route7 && CD.world.maps.Route7.encounters, 'Route7 should have encounters');

  let checkedMapSlots = 0;
  Object.entries(CD.world.maps).forEach(([mapName, mapData]) => {
    if (!mapData || !mapData.encounters) return;
    Object.entries(mapData.encounters).forEach(([terrain, enc]) => {
      if (!enc || !Array.isArray(enc.slots)) return;
      enc.slots.forEach((slot, i) => {
        const [speciesId, minLevel, maxLevel, weight] = slot;
        assert(CD.species.get(speciesId), `${mapName}.${terrain}[${i}]: species ${speciesId} should exist`);
        assert(weight > 0, `${mapName}.${terrain}[${i}]: weight should be > 0`);
        const minTrain = CD.train.make(speciesId, minLevel);
        assert.strictEqual(minTrain.id, speciesId, `${mapName}.${terrain}[${i}]: minLevel train id should match`);
        assert.strictEqual(minTrain.level, minLevel, `${mapName}.${terrain}[${i}]: minLevel train level should match`);
        assert(minTrain.stats.hp > 0, `${mapName}.${terrain}[${i}]: minLevel train should have positive HP`);
        const maxTrain = CD.train.make(speciesId, maxLevel);
        assert.strictEqual(maxTrain.id, speciesId, `${mapName}.${terrain}[${i}]: maxLevel train id should match`);
        assert.strictEqual(maxTrain.level, maxLevel, `${mapName}.${terrain}[${i}]: maxLevel train level should match`);
        checkedMapSlots++;
      });
    });
  });
  assert(checkedMapSlots > 0, 'Should have verified at least one map encounter slot');

  Object.entries(config.ENCOUNTER_TABLES).forEach(([tableName, slots]) => {
    slots.forEach((slot, i) => {
      assert(slot.species >= 1 && slot.species <= 151, `${tableName}[${i}]: species ID ${slot.species} should be in 1..151`);
      const minTrain = CD.train.make(slot.species, slot.minLevel);
      assert.strictEqual(minTrain.id, slot.species, `${tableName}[${i}]: CD.train.make at minLevel should succeed`);
      assert(minTrain.stats.hp > 0, `${tableName}[${i}]: generated train at minLevel should have positive HP`);
      const maxTrain = CD.train.make(slot.species, slot.maxLevel);
      assert.strictEqual(maxTrain.id, slot.species, `${tableName}[${i}]: CD.train.make at maxLevel should succeed`);
      assert(maxTrain.stats.hp > 0, `${tableName}[${i}]: generated train at maxLevel should have positive HP`);
    });
  });

  // Test 11: encounter-config.js comments match Conducted species registry and stay ASCII-clean
  console.log('Testing encounter-config.js slot comments against CD.species...');
  const configSource = fs.readFileSync(
    path.join(__dirname, '../src/data/encounter-config.js'),
    'utf8'
  );
  assert(!/\bELITE_FOUR\b/.test(configSource), 'encounter-config.js should not reference ELITE_FOUR');
  assert(!/[^\x00-\x7F]/.test(configSource), 'encounter-config.js should contain only ASCII characters');

  const slotCommentRe = /\{\s*species:\s*(\d+)\s*,\s*minLevel:\s*\d+\s*,\s*maxLevel:\s*\d+\s*,\s*weight:\s*\d+\s*\}\s*,\s*\/\/\s*([A-Z0-9_-]+)\s*\(([^)]+)\)/g;
  let matchedCommentSlots = 0;
  let match;
  while ((match = slotCommentRe.exec(configSource)) !== null) {
    matchedCommentSlots++;
    const speciesId = Number(match[1]);
    const commentName = match[2];
    const commentTypes = match[3];
    const sp = CD.species.get(speciesId);
    assert(sp, `Slot comment species ID ${speciesId} should exist in CD.species`);
    assert.strictEqual(
      commentName,
      sp.name.toUpperCase(),
      `Slot comment for species ${speciesId} should use Conducted name ${sp.name.toUpperCase()}, got ${commentName}`
    );
    const expectedTypes = sp.types.map(t => t.toUpperCase()).join('/');
    assert.strictEqual(
      commentTypes.toUpperCase(),
      expectedTypes,
      `Slot comment for species ${speciesId} should use types ${expectedTypes}, got ${commentTypes}`
    );
  }
  const totalTableSlots = Object.values(config.ENCOUNTER_TABLES).reduce((sum, slots) => sum + slots.length, 0);
  assert.strictEqual(
    matchedCommentSlots,
    totalTableSlots,
    `Every ENCOUNTER_TABLES slot (${totalTableSlots}) should have a matching Conducted species comment (matched ${matchedCommentSlots})`
  );

  console.log('All encounter config tests passed!');
  return true;
}

// Run the test
try {
  testEncounterConfigStructure();
  console.log('encounter-config.test: ok');
} catch (e) {
  console.error('encounter-config.test: FAIL', e.message);
  process.exit(1);
}
