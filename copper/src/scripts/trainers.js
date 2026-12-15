// Wild encounter tables, route trainers, and the first rival battle.
(function (CD) {
  'use strict';
  const W = CD.world, O = CD.overworld, U = CD.ui, E = CD.engine;
  const map = id => W.maps[id];
  const say = (t, sp) => U.say(t, sp ? { speaker: sp } : undefined);

  // [species, min level, max level, weight]; rate is out of 256 per step
  map('Route1').encounters = {
    grass: { rate: 26, slots: [[10, 2, 4, 32], [58, 2, 4, 28], [13, 3, 5, 18], [28, 3, 4, 10], [22, 3, 4, 7], [132, 3, 4, 5]] },
  };
  map('CoalHarbor').encounters = {
    yard: { rate: 30, slots: [[43, 5, 8, 24], [52, 6, 8, 18], [25, 5, 7, 18], [16, 5, 7, 14], [141, 5, 7, 10], [40, 6, 8, 8], [78, 7, 8, 5], [34, 6, 7, 3]] },
  };

  const expansionTables = {
    route2: { table: CD.encounterConfig.ENCOUNTER_TABLES.ROUTE_2_COASTAL, rate: 26 },
    route3: { table: CD.encounterConfig.ENCOUNTER_TABLES.ROUTE_3_VOLTAGE_VALLEY, rate: 26 },
    route4: { table: CD.encounterConfig.ENCOUNTER_TABLES.ROUTE_4_WHISTLESTOP, rate: 26 },
    route5: { table: CD.encounterConfig.ENCOUNTER_TABLES.ROUTE_5_IRON_MOUNTAIN, rate: 26 },
    route6: { table: CD.encounterConfig.ENCOUNTER_TABLES.ROUTE_6_OLD_SIDING, rate: 28 },
    route7: { table: CD.encounterConfig.ENCOUNTER_TABLES.ROUTE_7_SUNSET_DESERT, rate: 28 },
    route8: { table: CD.encounterConfig.ENCOUNTER_TABLES.ROUTE_8_FROZEN_TUNDRA, rate: 30 },
    grass: { table: CD.encounterConfig.ENCOUNTER_TABLES.MID_GAME_GRASS, rate: 26 },
    mountain: { table: CD.encounterConfig.ENCOUNTER_TABLES.MOUNTAIN_TRAILS, rate: 26 },
    cave: { table: CD.encounterConfig.ENCOUNTER_TABLES.CAVE_DUNGEONS, rate: 26 },
    late: { table: CD.encounterConfig.ENCOUNTER_TABLES.LATE_GAME, rate: 30 },
    terminus: { table: CD.encounterConfig.ENCOUNTER_TABLES.GRAND_TERMINUS, rate: 30 },
  };
  const expansionMaps = {
    Route2: 'route2', Route3: 'route3', Route4: 'route4', Route5: 'route5',
    Route6: 'route6', Route7: 'route7', Route8: 'route8',
    WhistlestopForest: 'grass', VoltageValley: 'grass', IronMountainRange: 'mountain',
    SunsetDesert: 'late', FrozenTundra: 'mountain', TerminusTunnel: 'terminus', VictoryRoad: 'terminus',
    RadioactiveCaves: 'cave', MysteryTower: 'late', PowerPlant: 'late',
    SpaceStation: 'late', WeatherInstitute: 'grass', TrainMuseum: 'grass', HotSprings: 'grass',
  };
  for (const [id, tableName] of Object.entries(expansionMaps)) {
    const entry = expansionTables[tableName];
    map(id).encounters = { grass: { slots: entry.table.map(slot => [slot.species, slot.minLevel, slot.maxLevel, slot.weight]), rate: entry.rate } };
  }

  const add = (id, n) => { (map(id).npcs = map(id).npcs || []).push(n); };
  add('Route1', { id: 'r1youngster', sprite: 'youngster', x: 5, y: 8, dir: 'right', move: 'still',
    trainer: { id: 'r1youngster', cls: 'YOUNGSTER', name: 'TOBY', sight: 4, prize: 16, party: [[10, 5], [10, 5]],
      intro: "Hey! You've got a train! Mine are the fastest on Route 1!", defeat: "Aw, my Trackie missed its connection...", post: 'I\'m going to train in the tall grass until my trains never miss a timetable.' } });
  add('Route1', { id: 'r1lass', sprite: 'lass', look: { hair: '#5a3a28' }, x: 15, y: 17, dir: 'left', move: 'still',
    trainer: { id: 'r1lass', cls: 'LASS', name: 'PENNY', sight: 3, prize: 18, party: [[10, 5], [4, 5]],
      intro: 'Our eyes met! That means we battle. Those are the rules of the rails!', defeat: "Oh! You're strong. My Sparkart's all tuckered out.", post: 'Sparkart go fast with electricity. I use the newest tech!' } });
  add('Route1', { id: 'r1bugkid', sprite: 'bugkid', x: 12, y: 24, dir: 'left', move: 'still',
    trainer: { id: 'r1bugkid', cls: 'RAIL FAN', name: 'RORY', sight: 3, prize: 12, party: [[10, 5], [10, 6], [11, 7]],
      intro: "I've been spotting trains all morning! Let me see yours up close!", defeat: 'Wow! I have to write that down in my spotter book.', post: 'Trackie turn into Coachoon, and then something amazing. Keep training and see!' } });

  // Route 2 - Coastal Line (between Coal Harbor and Voltage City, ~lv 13-15)
  add('Route2', { id: 'r2deckhand', sprite: 'sailor', x: 7, y: 14, dir: 'right', move: 'still',
    trainer: { id: 'r2deckhand', cls: 'COAST GUARD', name: 'BRAM', sight: 4, prize: 24, party: [[16, 13], [13, 14]],
      intro: 'Salt spray keeps the coastal rails slick! Let us see if your brakes hold up.',
      defeat: 'Steady wheelwork! You rolled right past my harbor crew.',
      post: 'The sea breeze hits hard along Route 2, so check your couplings before heading north.' } });
  add('Route2', { id: 'r2lineman', sprite: 'worker', look: { hatCol: '#e8c040', shirt: '#3a78c8' }, x: 13, y: 5, dir: 'left', move: 'still',
    trainer: { id: 'r2lineman', cls: 'WIRE RUNNER', name: 'TESSA', sight: 4, prize: 26, party: [[28, 14], [134, 15]],
      intro: 'I string overhead lines out from Voltage City! Care to test the current?',
      defeat: 'Blew my fuse! You are ready for the city grid.',
      post: 'Voltage City lies just ahead. Electric trains run fast, so keep your pace sharp.' } });

  // Route 3 - Voltage Valley (beyond Voltage City, ~lv 19-21)
  add('Route3', { id: 'r3commuter', sprite: 'clerk', x: 14, y: 13, dir: 'left', move: 'still',
    trainer: { id: 'r3commuter', cls: 'DISPATCHER', name: 'ORSON', sight: 4, prize: 30, party: [[59, 19], [91, 20]],
      intro: 'Timetable check! Every conductor on the valley line gets a quick inspection.',
      defeat: 'Right on schedule! I cannot argue with a clean run like that.',
      post: 'Voltage Valley connects the city express to the forest branch. Punctuality matters here.' } });
  add('Route3', { id: 'r3signaler', sprite: 'lass', look: { hair: '#3a6ab0', shirt: '#e8c040' }, x: 6, y: 5, dir: 'right', move: 'still',
    trainer: { id: 'r3signaler', cls: 'SIGNAL TECH', name: 'NORA', sight: 4, prize: 32, party: [[125, 20], [137, 21]],
      intro: 'Green lamp means go, red lamp means battle! My signal lamps just turned red.',
      defeat: 'All signals clear! You read every switch I threw.',
      post: 'We relay radio dispatches across the whole valley from this stretch of track.' } });

  // Route 4 - Whistlestop Way (approaching Steamspring Village, ~lv 22-24)
  add('Route4', { id: 'r4spotter', sprite: 'bugkid', look: { shirt: '#4a8a4a' }, x: 6, y: 14, dir: 'right', move: 'still',
    trainer: { id: 'r4spotter', cls: 'TIMBER SCOUT', name: 'MILO', sight: 4, prize: 34, party: [[23, 22], [81, 23]],
      intro: 'The forest line smells like pine and hot cinders! Show me what pulls your consist.',
      defeat: 'Timber! My logging cars could not budge your team.',
      post: 'Old branch trains love the shade along Whistlestop Way.' } });
  add('Route4', { id: 'r4stoker', sprite: 'conductor', look: { hatCol: '#7a3a2a', shirt: '#7a3a2a' }, x: 13, y: 9, dir: 'left', move: 'still',
    trainer: { id: 'r4stoker', cls: 'FIREBOXER', name: 'HATTIE', sight: 4, prize: 36, party: [[19, 23], [132, 24], [78, 24]],
      intro: 'Steam pressure is climbing! Nobody rolls into Steamspring Village without a warm-up.',
      defeat: 'Whew, you let the steam right out of my boiler!',
      post: 'Steamspring Village is just up the grade. Respect the old iron when you get there.' } });

  // Route 5 - Iron Mountain (between Diesel Den and Maglev Heights, ~lv 29-31)
  add('Route5', { id: 'r5quarryman', sprite: 'worker', look: { hatCol: '#c8603a', shirt: '#6a5a4a' }, x: 14, y: 14, dir: 'left', move: 'still',
    trainer: { id: 'r5quarryman', cls: 'TRACK LAYER', name: 'GARTH', sight: 4, prize: 40, party: [[44, 29], [82, 30]],
      intro: 'We spiked these rails into solid granite! Let us see if your trains can climb Iron Mountain.',
      defeat: 'Solid as bedrock! My ore haulers met their match.',
      post: 'Steep grades eat weak axles for breakfast. Keep your heavy hitters tuned.' } });
  add('Route5', { id: 'r5climber', sprite: 'fisher', look: { shirt: '#5a6a8a' }, x: 6, y: 5, dir: 'right', move: 'still',
    trainer: { id: 'r5climber', cls: 'GRADE PILOT', name: 'VERA', sight: 4, prize: 42, party: [[114, 30], [32, 31], [116, 31]],
      intro: 'Halfway to the clouds and the rails start humming! Ready for a high-altitude run?',
      defeat: 'Clean ascent! You handled the switchbacks without slipping once.',
      post: 'Maglev Heights sits just past the ridge, where trains glide right off the steel.' } });

  // Route 6 - The Old Siding (between Maglev Heights and Ghost Rail Graveyard, ~lv 35-38)
  add('Route6', { id: 'r6lantern', sprite: 'oldman', look: { shirt: '#4a3a5a' }, x: 7, y: 13, dir: 'right', move: 'still',
    trainer: { id: 'r6lantern', cls: 'NIGHT WATCH', name: 'SILAS', sight: 4, prize: 46, party: [[41, 35], [50, 36]],
      intro: 'Hold your lantern high along the Old Siding. Stray consists still roll down these rails.',
      defeat: 'Not spooked a bit, eh? The old cars will remember your whistle.',
      post: 'Every retired carriage leaves an echo on Route 6 after dusk.' } });
  add('Route6', { id: 'r6archivist', sprite: 'granny', look: { shirt: '#5a4a7a' }, x: 13, y: 5, dir: 'left', move: 'still',
    trainer: { id: 'r6archivist', cls: 'RAIL KEEPER', name: 'AGNES', sight: 4, prize: 48, party: [[14, 36], [119, 37], [42, 38]],
      intro: 'I log every forgotten timetable between here and the Graveyard. Let me log your battle too!',
      defeat: 'What a spirited run! Worthy of the front page of my ledger.',
      post: 'Ghost Rail Graveyard waits ahead. Listen closely and you will hear the phantom bell.' } });

  // Route 7 - Sunset Desert (between Ghost Rail Graveyard and Nuclear Station, ~lv 41-44)
  add('Route7', { id: 'r7outrider', sprite: 'grunt', look: { shirt: '#8a5a3a', shirt2: '#e8c040' }, x: 14, y: 14, dir: 'left', move: 'still',
    trainer: { id: 'r7outrider', cls: 'DUNE RUNNER', name: 'CALEB', sight: 4, prize: 52, party: [[20, 41], [84, 42], [26, 43]],
      intro: 'Heat shimmer bends the horizon out here! Only tough engines survive the desert crossing.',
      defeat: 'Outrun in my own sandstorm! Your crew runs cool under pressure.',
      post: 'Keep sand out of your bearings on Route 7, or you will stall before the station.' } });
  add('Route7', { id: 'r7inspector', sprite: 'aide', look: { shirt2: '#5a8a3a' }, x: 6, y: 9, dir: 'right', move: 'still',
    trainer: { id: 'r7inspector', cls: 'GRID SURVEYOR', name: 'PETRA', sight: 4, prize: 54, party: [[106, 42], [79, 43], [47, 44]],
      intro: 'Perimeter telemetry check! All conductors bound for Nuclear Station must pass a field trial.',
      defeat: 'Readings off the charts! Clearance granted for the north line.',
      post: 'Nuclear Station draws power from deep beneath the desert. Stay sharp inside.' } });

  // Route 8 - Frozen Tundra (between Nuclear Station and Monorail Mountaintop, ~lv 46-50)
  add('Route8', { id: 'r8plowman', sprite: 'conductor', look: { hatCol: '#3a5a8a', shirt: '#3a5a8a' }, x: 7, y: 14, dir: 'right', move: 'still',
    trainer: { id: 'r8plowman', cls: 'SNOW PLOWER', name: 'SOREN', sight: 4, prize: 58, party: [[74, 46], [38, 47], [90, 48]],
      intro: 'I clear drifts off the tundra line all winter! Let us see if your team can break the ice.',
      defeat: 'Plowed right through my best consist! You have real summit grit.',
      post: 'The wind bites harder every mile north toward Monorail Mountaintop.' } });
  add('Route8', { id: 'r8ace', sprite: 'sailor', look: { hatCol: '#4a7ab0', stripes: '#4a7ab0' }, x: 13, y: 5, dir: 'left', move: 'still',
    trainer: { id: 'r8ace', cls: 'SUMMIT GUIDE', name: 'FREYA', sight: 4, prize: 62, party: [[94, 48], [146, 49], [39, 50]],
      intro: 'Only conductors with seven badges make it up this frostbound grade. Show me your balance!',
      defeat: 'Flawless poise on slick rails! The summit awaits you.',
      post: 'Monorail Mountaintop stands just beyond the snowline. Give the final Stationmaster everything you have.' } });

  // ---------- the first rival battle, right there in the lab ----------
  CD.story.rivalBattle = function* (rv) {
    const st = CD.state, R = st.rivalName;
    yield* say(`Wait, {PLAYER}! Let's check out our trains! Come on, I'll take you on!`, R);
    CD.audio.music('rival');
    // walk down in front of the player
    const p = CD.ow.player;
    const path = CD.story.path(rv.x, rv.y, p.x + 1, rv.y, true).concat(CD.story.path(p.x + 1, rv.y, p.x + 1, p.y));
    yield* O.walk(rv, path, { force: true });
    O.faceToward(rv, p); O.faceToward(p, rv);
    const n = { id: 'rivalLab', sprite: 'rival', trainer: {
      id: 'rival1', name: R, prize: 20, party: [[st.rivalStarter, 5]], music: 'trainer', ai: 'ace',
      defeat: 'What? Unbelievable! I picked the wrong egg!',
    } };
    const res = yield* CD.encounters.fightTrainer(n, { noBlackout: true });
    CD.state.flags.beatRival1 = res === 'win';
    if (res !== 'win') { CD.state.trainers.rival1 = true; yield* say('Yeah! Am I great or what? Just like I planned!', R); }
    yield* say("Fine. I'll toughen up out on the rails. See you at Coal Harbor, {PLAYER}!", R);
    CD.audio.music('lab');
    yield* O.walk(rv, CD.story.path(rv.x, rv.y, 5, rv.y, true).concat(CD.story.path(5, rv.y, 5, 11)), { force: true });
    CD.story.despawn(rv); CD.state.flags.rivalLeftLab = true;
  };

  // ---------- follow-up rival rematches (optional, retryable) ----------
  function rivalStarterBase(st) {
    return [1, 4, 7].includes(st.rivalStarter) ? st.rivalStarter : 4;
  }
  function uniqueBadgeCount(st) {
    return new Set(Array.isArray(st.badges) ? st.badges : []).size;
  }

  function* rivalCoalHarborTalk(n) {
    const st = CD.state;
    const flags = st.flags || (st.flags = {});
    const R = st.rivalName || 'BLAKE';
    if (flags.rivalCoalHarborComplete) {
      yield* say("You held the coastal timetable, {PLAYER}. I am heading for the summit line next -- do not keep me waiting!", R);
      return;
    }
    if (!flags.rivalLeftLab || uniqueBadgeCount(st) < 1) {
      yield* say("Still warming up at the docks, {PLAYER}? Earn your first Rail Badge and then we will test our consists!", R);
      return;
    }
    yield* say("Ha! Look who made it to Coal Harbor with a badge already. My consist has been hauling double shifts on the coast!", R);
    const base = rivalStarterBase(st);
    n.trainer = {
      id: 'rivalCoalHarbor', name: R, prize: 80, ai: 'ace', music: 'trainer',
      party: [[58, 12], [13, 13], [base, 14]],
      intro: "All aboard, {PLAYER}! Let us see whose train rules the harbor line!",
      defeat: "Whoa -- you out-pulled my whole harbor consist!",
    };
    let res;
    try {
      res = yield* CD.encounters.fightTrainer(n, { noBlackout: true });
    } finally {
      n.trainer = null;
    }
    if (res === 'win') {
      flags.rivalCoalHarborComplete = true;
      yield* say("Not bad at all, {PLAYER}. Take these spare couplings -- I want you at full steam when we meet on the mountain!", R);
      yield* CD.story.give('greatball', 2, '{PLAYER} received 2 EXPRESSBALL!');
    } else {
      yield* say("Hah! My coastal consist still leads the timetable. Tune up at Harbor Depot and challenge me again anytime!", R);
    }
  }
  add('CoalHarbor', { id: 'rivalCoalHarbor', sprite: 'rival', x: 15, y: 5, dir: 'down', move: 'still', talk: rivalCoalHarborTalk });

  function* rivalSummitTalk(n) {
    const st = CD.state;
    const flags = st.flags || (st.flags = {});
    const R = st.rivalName || 'BLAKE';
    if (flags.rivalSummitComplete) {
      yield* say("Every gauge on the mountain knows your whistle now, {PLAYER}. Go show the Grand Terminus what Piston Town built!", R);
      return;
    }
    if (!flags.rivalLeftLab || (!flags.rivalCoalHarborComplete && uniqueBadgeCount(st) < 7)) {
      yield* say("The summit beam is no place for half-tuned engines, {PLAYER}. Beat me at Coal Harbor or earn seven Rail Badges first!", R);
      return;
    }
    yield* say("You climbed all the way to Monorail Mountaintop, {PLAYER}! Before you face the summit line, settle the score with my full express!", R);
    const finalStarter = rivalStarterBase(st) + 2;
    n.trainer = {
      id: 'rivalSummit', name: R, prize: 360, ai: 'ace', music: 'trainer',
      party: [[60, 46], [15, 48], [33, 50], [finalStarter, 52]],
      intro: "Full throttle on the high beam! Show me everything you learned along the line!",
      defeat: "Unbelievable... my summit express could not outrun you!",
    };
    let res;
    try {
      res = yield* CD.encounters.fightTrainer(n, { noBlackout: true });
    } finally {
      n.trainer = null;
    }
    if (res === 'win') {
      flags.rivalSummitComplete = true;
      yield* say("Alright, {PLAYER}, you earned the lead locomotive. Keep this overhaul kit for the Grand Terminus!", R);
      yield* CD.story.give('fulloverhaul', 1, '{PLAYER} received a FULL OVERHAUL!');
    } else {
      yield* say("The mountain air makes my express run faster! Rest at Summit Depot and give me a rematch whenever you are ready.", R);
    }
  }
  add('MonorailMountaintop', { id: 'rivalSummit', sprite: 'rival', x: 13, y: 7, dir: 'down', move: 'still', talk: rivalSummitTalk });

  CD.encounters.wireTrainers();
})(window.CD);
