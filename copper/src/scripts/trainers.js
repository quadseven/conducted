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
    voltageValley: { table: CD.encounterConfig.ENCOUNTER_TABLES.VOLTAGE_VALLEY, rate: 26 },
    whistlestopForest: { table: CD.encounterConfig.ENCOUNTER_TABLES.WHISTLESTOP_FOREST, rate: 26 },
    hotSprings: { table: CD.encounterConfig.ENCOUNTER_TABLES.HOT_SPRINGS, rate: 26 },
    ironMountainRange: { table: CD.encounterConfig.ENCOUNTER_TABLES.IRON_MOUNTAIN_RANGE, rate: 26 },
    orbitalRailport: { table: CD.encounterConfig.ENCOUNTER_TABLES.ORBITAL_RAILPORT, rate: 28 },
    signalSpire: { table: CD.encounterConfig.ENCOUNTER_TABLES.SIGNAL_SPIRE, rate: 28 },
    sunsetDesert: { table: CD.encounterConfig.ENCOUNTER_TABLES.SUNSET_DESERT, rate: 28 },
    turbinePowerhouse: { table: CD.encounterConfig.ENCOUNTER_TABLES.TURBINE_POWERHOUSE, rate: 28 },
    radioactiveCaves: { table: CD.encounterConfig.ENCOUNTER_TABLES.RADIOACTIVE_CAVES, rate: 26 },
    frozenTundra: { table: CD.encounterConfig.ENCOUNTER_TABLES.FROZEN_TUNDRA, rate: 30 },
    summitSwitchbacks: { table: CD.encounterConfig.ENCOUNTER_TABLES.SUMMIT_SWITCHBACKS, rate: 30 },
    terminus: { table: CD.encounterConfig.ENCOUNTER_TABLES.GRAND_TERMINUS, rate: 30 },
  };
  const expansionMaps = {
    Route2: 'route2', Route3: 'route3', Route4: 'route4', Route5: 'route5',
    Route6: 'route6', Route7: 'route7', Route8: 'route8',
    VoltageValley: 'voltageValley', WhistlestopForest: 'whistlestopForest', HotSprings: 'hotSprings',
    IronMountainRange: 'ironMountainRange', OrbitalRailport: 'orbitalRailport', SignalSpire: 'signalSpire',
    SunsetDesert: 'sunsetDesert', TurbinePowerhouse: 'turbinePowerhouse', RadioactiveCaves: 'radioactiveCaves',
    FrozenTundra: 'frozenTundra', SummitSwitchbacks: 'summitSwitchbacks', TerminusTunnel: 'terminus',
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

  // ---------- Optional branch zones and landmarks (guides, healing, errands, and scaled trainers) ----------
  function makeSpecialErrandTalk(errand) {
    return function* () {
      const st = CD.state || (CD.state = CD.freshState());
      if (!st.flags || typeof st.flags !== 'object') st.flags = {};
      if (!st.bag || typeof st.bag !== 'object') st.bag = {};
      if (st.flags[errand.flag]) {
        yield* CD.story.runDialogue(errand.doneDialogue, 'start');
        return;
      }
      yield* CD.story.runDialogue(errand.dialogue, 'start');
    };
  }

  const SPECIAL_ERRANDS = {
    VoltageValley: {
      flag: 'specialErrandVoltageValleyComplete',
      dialogue: {
        start: {
          speaker: 'LINEKEEPER',
          text: 'Our valley feeder relays drifted out of phase after the morning surge. Can you help verify the feeder bus reading?',
          choices: [
            { label: 'Check relay', next: 'inspect' },
            { label: 'Not now', next: 'decline' },
          ],
        },
        inspect: {
          speaker: 'LINEKEEPER',
          text: 'The twin overhead feeders run north of the stone plaza. Which setting balances a flickering branch circuit safely?',
          choices: [
            { label: 'Ground shunt', next: 'complete' },
            { label: 'Check again', next: 'retry' },
          ],
        },
        complete: {
          speaker: 'LINEKEEPER',
          text: 'Spot on, {PLAYER}! Engaging the ground shunt steadied the whole valley grid. Take these spare fuses for the line.',
          set: 'specialErrandVoltageValleyComplete',
          give: { item: 'parlyzheal', count: 2, text: '{PLAYER} received 2 RESET FUSE!' },
          end: true,
        },
        decline: {
          speaker: 'LINEKEEPER',
          text: 'No rush. The feeder panel stays right here whenever you have a moment to lend a hand.',
          end: true,
        },
        retry: {
          speaker: 'LINEKEEPER',
          text: 'Give the circuit diagram another thought and check back whenever you are ready.',
          end: true,
        },
      },
      doneDialogue: {
        start: {
          speaker: 'LINEKEEPER',
          text: 'The Voltage Valley relays are humming smoothly thanks to your check, {PLAYER}.',
          end: true,
        },
      },
    },
    WhistlestopForest: {
      flag: 'specialErrandWhistlestopForestComplete',
      dialogue: {
        start: {
          speaker: 'FORESTER',
          text: 'Pine cones jammed our whistle-post chimes along the logging spur. Want to help test the timber signal?',
          choices: [
            { label: 'Test chime', next: 'inspect' },
            { label: 'Maybe later', next: 'decline' },
          ],
        },
        inspect: {
          speaker: 'FORESTER',
          text: 'Two short blasts warn branch engines of a curve ahead. Ready to pull the cord and clear the signal post?',
          choices: [
            { label: 'Sound two blasts', next: 'complete' },
            { label: 'Hold off', next: 'retry' },
          ],
        },
        complete: {
          speaker: 'FORESTER',
          text: 'Loud and clear through the pines, {PLAYER}! Take this spare Expressball from the forestry shed.',
          set: 'specialErrandWhistlestopForestComplete',
          give: { item: 'greatball', count: 1, text: '{PLAYER} received an EXPRESSBALL!' },
          end: true,
        },
        decline: {
          speaker: 'FORESTER',
          text: 'All right, enjoy the forest air. Drop back by if you want to ring the timber post.',
          end: true,
        },
        retry: {
          speaker: 'FORESTER',
          text: 'Take a breather under the pines and check back when you are ready to sound the post.',
          end: true,
        },
      },
      doneDialogue: {
        start: {
          speaker: 'FORESTER',
          text: 'Every logging train on the branch can hear our whistle post again, {PLAYER}.',
          end: true,
        },
      },
    },
    HotSprings: {
      flag: 'specialErrandHotSpringsComplete',
      dialogue: {
        start: {
          speaker: 'STOKER',
          text: 'We pipe mineral steam from the north pools to warm the Steamspring boilers. Care to help log the valve pressure?',
          choices: [
            { label: 'Log pressure', next: 'inspect' },
            { label: 'Not now', next: 'decline' },
          ],
        },
        inspect: {
          speaker: 'STOKER',
          text: 'The gauge sits right at green when the spring vent is open halfway. Should we lock the valve at half-vent?',
          choices: [
            { label: 'Lock half-vent', next: 'complete' },
            { label: 'Wait a bit', next: 'retry' },
          ],
        },
        complete: {
          speaker: 'STOKER',
          text: 'Steady pressure across every pipe, {PLAYER}! Here is a bottle of Boiler Tonic from our bathhouse store.',
          set: 'specialErrandHotSpringsComplete',
          give: { item: 'boilertonic', count: 1, text: '{PLAYER} received a BOILER TONIC!' },
          end: true,
        },
        decline: {
          speaker: 'STOKER',
          text: 'No trouble at all. Soak up the steam and stop by if you want to check the valve.',
          end: true,
        },
        retry: {
          speaker: 'STOKER',
          text: 'Let the gauge settle for a minute and speak up when you are ready to lock it in.',
          end: true,
        },
      },
      doneDialogue: {
        start: {
          speaker: 'STOKER',
          text: 'The thermal pipes are holding steady all the way back to Steamspring Village, {PLAYER}.',
          end: true,
        },
      },
    },
    IronMountainRange: {
      flag: 'specialErrandIronMountainRangeComplete',
      dialogue: {
        start: {
          speaker: 'SURVEYOR',
          text: 'Rockfall shook one of our granite grade markers on the ore spur. Could you help sight the track level?',
          choices: [
            { label: 'Sight grade', next: 'inspect' },
            { label: 'Not now', next: 'decline' },
          ],
        },
        inspect: {
          speaker: 'SURVEYOR',
          text: 'Heavy ore cars need dry sand on steep granite rails. Which hopper fills the sanding box before a climb?',
          choices: [
            { label: 'Granite grit', next: 'complete' },
            { label: 'Check notes', next: 'retry' },
          ],
        },
        complete: {
          speaker: 'SURVEYOR',
          text: 'Solid call, {PLAYER}! Dry granite grit keeps every axle gripping the ridge. Take this Freightball for the climb.',
          set: 'specialErrandIronMountainRangeComplete',
          give: { item: 'ultraball', count: 1, text: '{PLAYER} received a FREIGHTBALL!' },
          end: true,
        },
        decline: {
          speaker: 'SURVEYOR',
          text: 'Watch your footing on the gravel. I will be right here if you decide to help.',
          end: true,
        },
        retry: {
          speaker: 'SURVEYOR',
          text: 'Take a look along the granite ridge and come back when you are ready to sign the survey.',
          end: true,
        },
      },
      doneDialogue: {
        start: {
          speaker: 'SURVEYOR',
          text: 'Our ore spur survey is logged and cleared, {PLAYER}. Safe hauling up the mountain!',
          end: true,
        },
      },
    },
    OrbitalRailport: {
      flag: 'specialErrandOrbitalRailportComplete',
      dialogue: {
        start: {
          speaker: 'CONTROLLER',
          text: 'Launch-deck beacons need a manual ping before the next maglev test run. Want to assist with the deck check?',
          choices: [
            { label: 'Run deck check', next: 'inspect' },
            { label: 'Not now', next: 'decline' },
          ],
        },
        inspect: {
          speaker: 'CONTROLLER',
          text: 'Every high-altitude rail needs polarity sync before lift-off. Ready to confirm the magnetic beacon lock?',
          choices: [
            { label: 'Confirm lock', next: 'complete' },
            { label: 'Hold check', next: 'retry' },
          ],
        },
        complete: {
          speaker: 'CONTROLLER',
          text: 'Telemetry is green across the railport deck, {PLAYER}! Take this Heavy Couple from our test bay.',
          set: 'specialErrandOrbitalRailportComplete',
          give: { item: 'heavycouple', count: 1, text: '{PLAYER} received a HEAVY COUPLE!' },
          end: true,
        },
        decline: {
          speaker: 'CONTROLLER',
          text: 'Copy that. The beacon console stays online if you want to help later.',
          end: true,
        },
        retry: {
          speaker: 'CONTROLLER',
          text: 'Standing by on deck channel one. Ping me whenever you are ready to confirm lock.',
          end: true,
        },
      },
      doneDialogue: {
        start: {
          speaker: 'CONTROLLER',
          text: 'All launch-deck beacons are locked and synced thanks to your check, {PLAYER}.',
          end: true,
        },
      },
    },
    SignalSpire: {
      flag: 'specialErrandSignalSpireComplete',
      dialogue: {
        start: {
          speaker: 'LAMPMAN',
          text: 'Fog dimmed the upper semaphore glass on Signal Spire. Will you help trim the relay lantern wick?',
          choices: [
            { label: 'Trim lantern', next: 'inspect' },
            { label: 'Not now', next: 'decline' },
          ],
        },
        inspect: {
          speaker: 'LAMPMAN',
          text: 'A clear amber beam guides night expresses past the graveyard switches. Ready to raise the amber lens?',
          choices: [
            { label: 'Raise amber lens', next: 'complete' },
            { label: 'Wait a moment', next: 'retry' },
          ],
        },
        complete: {
          speaker: 'LAMPMAN',
          text: 'That beam cuts straight through the mist, {PLAYER}! Keep these Full Service kits for dark tracks ahead.',
          set: 'specialErrandSignalSpireComplete',
          give: { item: 'fullheal', count: 2, text: '{PLAYER} received 2 FULL SERVICE!' },
          end: true,
        },
        decline: {
          speaker: 'LAMPMAN',
          text: 'Keep your own lamps bright out here. Come back anytime if you want to lend a hand.',
          end: true,
        },
        retry: {
          speaker: 'LAMPMAN',
          text: 'No hurry. The lantern housing is open whenever you are ready to raise the lens.',
          end: true,
        },
      },
      doneDialogue: {
        start: {
          speaker: 'LAMPMAN',
          text: 'The Signal Spire lantern is shining steady over the ghost yards, {PLAYER}.',
          end: true,
        },
      },
    },
    SunsetDesert: {
      flag: 'specialErrandSunsetDesertComplete',
      dialogue: {
        start: {
          speaker: 'PROSPECTOR',
          text: 'Windblown red sand buried our desert water-tower gauge. Care to help clear the sighting pipe?',
          choices: [
            { label: 'Clear gauge', next: 'inspect' },
            { label: 'Not now', next: 'decline' },
          ],
        },
        inspect: {
          speaker: 'PROSPECTOR',
          text: 'Desert engines burn through coolant fast on this spur. Should we flush the grit trap before opening the tap?',
          choices: [
            { label: 'Flush grit trap', next: 'complete' },
            { label: 'Hold on', next: 'retry' },
          ],
        },
        complete: {
          speaker: 'PROSPECTOR',
          text: 'Clean water flowing again, {PLAYER}! Take this Steam Elixir from my desert supply pack.',
          set: 'specialErrandSunsetDesertComplete',
          give: { item: 'steamelixir', count: 1, text: '{PLAYER} received a STEAM ELIXIR!' },
          end: true,
        },
        decline: {
          speaker: 'PROSPECTOR',
          text: 'Fair enough, stay out of the midday glare. I will be here by the dunes.',
          end: true,
        },
        retry: {
          speaker: 'PROSPECTOR',
          text: 'Shake the sand from your boots and let me know when you are ready to flush the trap.',
          end: true,
        },
      },
      doneDialogue: {
        start: {
          speaker: 'PROSPECTOR',
          text: 'The desert water gauge is spotless now, {PLAYER}. Every passing locomotive thanks you.',
          end: true,
        },
      },
    },
    TurbinePowerhouse: {
      flag: 'specialErrandTurbinePowerhouseComplete',
      dialogue: {
        start: {
          speaker: 'TECHNICIAN',
          text: 'Turbine bay two is running slightly out of sync with Nuclear Station. Can you help balance the load switch?',
          choices: [
            { label: 'Balance load', next: 'inspect' },
            { label: 'Not now', next: 'decline' },
          ],
        },
        inspect: {
          speaker: 'TECHNICIAN',
          text: 'We route auxiliary power through the north busbars first. Ready to engage the phase damper?',
          choices: [
            { label: 'Engage damper', next: 'complete' },
            { label: 'Recheck meter', next: 'retry' },
          ],
        },
        complete: {
          speaker: 'TECHNICIAN',
          text: 'Zero vibration on the turbine floor, {PLAYER}! Take this Jump Start from our emergency locker.',
          set: 'specialErrandTurbinePowerhouseComplete',
          give: { item: 'revive', count: 1, text: '{PLAYER} received a JUMP START!' },
          end: true,
        },
        decline: {
          speaker: 'TECHNICIAN',
          text: 'Understood. Mind the humming coils if you explore the upper deck.',
          end: true,
        },
        retry: {
          speaker: 'TECHNICIAN',
          text: 'Take another look at the meter needles and tell me when you are ready to engage the damper.',
          end: true,
        },
      },
      doneDialogue: {
        start: {
          speaker: 'TECHNICIAN',
          text: 'Turbine bay two is running smooth as silk since you balanced the damper, {PLAYER}.',
          end: true,
        },
      },
    },
    RadioactiveCaves: {
      flag: 'specialErrandRadioactiveCavesComplete',
      dialogue: {
        start: {
          speaker: 'GEOLOGIST',
          text: 'My ore scanner picked up resonant veins where Goldrusher and Bellringer nest. Want to help calibrate the probe?',
          choices: [
            { label: 'Calibrate probe', next: 'inspect' },
            { label: 'Not now', next: 'decline' },
          ],
        },
        inspect: {
          speaker: 'GEOLOGIST',
          text: 'Cavern ore hums at a low steady pitch. Should we filter out tunnel echo before logging the reading?',
          choices: [
            { label: 'Filter echo', next: 'complete' },
            { label: 'Wait a second', next: 'retry' },
          ],
        },
        complete: {
          speaker: 'GEOLOGIST',
          text: 'Crystal-clear ore map, {PLAYER}! Here is a Full Overhaul from our cavern expedition kit.',
          set: 'specialErrandRadioactiveCavesComplete',
          give: { item: 'fulloverhaul', count: 1, text: '{PLAYER} received a FULL OVERHAUL!' },
          end: true,
        },
        decline: {
          speaker: 'GEOLOGIST',
          text: 'No problem. Watch the glowing moss as you explore the deep tunnels.',
          end: true,
        },
        retry: {
          speaker: 'GEOLOGIST',
          text: 'Listen to the tunnel chime for a moment and check back when you are ready to calibrate.',
          end: true,
        },
      },
      doneDialogue: {
        start: {
          speaker: 'GEOLOGIST',
          text: 'The cavern ore chart is complete thanks to you, {PLAYER}. Good luck hunting rare trains!',
          end: true,
        },
      },
    },
    FrozenTundra: {
      flag: 'specialErrandFrozenTundraComplete',
      dialogue: {
        start: {
          speaker: 'SPOTTER',
          text: 'Frost crusted over our tundra switch heaters west of Route 8. Can you help prime the de-icer line?',
          choices: [
            { label: 'Prime de-icer', next: 'inspect' },
            { label: 'Not now', next: 'decline' },
          ],
        },
        inspect: {
          speaker: 'SPOTTER',
          text: 'Warm air clears snowdrifts without warping cold rails. Ready to open the steady-warmth manifold?',
          choices: [
            { label: 'Open manifold', next: 'complete' },
            { label: 'Hold off', next: 'retry' },
          ],
        },
        complete: {
          speaker: 'SPOTTER',
          text: 'The switch points thawed right out, {PLAYER}! Take this Turbo Couple for the frostbound trains out here.',
          set: 'specialErrandFrozenTundraComplete',
          give: { item: 'turbocouple', count: 1, text: '{PLAYER} received a TURBO COUPLE!' },
          end: true,
        },
        decline: {
          speaker: 'SPOTTER',
          text: 'Keep warm out on the drifts. I will stay by the heater box if you want to help later.',
          end: true,
        },
        retry: {
          speaker: 'SPOTTER',
          text: 'Catch your breath out of the wind and let me know when you are ready to open the manifold.',
          end: true,
        },
      },
      doneDialogue: {
        start: {
          speaker: 'SPOTTER',
          text: 'The Frozen Tundra switches are ice-free thanks to your help, {PLAYER}.',
          end: true,
        },
      },
    },
    SummitSwitchbacks: {
      flag: 'specialErrandSummitSwitchbacksComplete',
      dialogue: {
        start: {
          speaker: 'PATHFINDER',
          text: 'High ridge winds knocked loose a reflector post along the switchbacks. Will you help align the summit marker?',
          choices: [
            { label: 'Align marker', next: 'inspect' },
            { label: 'Not now', next: 'decline' },
          ],
        },
        inspect: {
          speaker: 'PATHFINDER',
          text: 'Every climber checks the ridge reflector before entering Terminus Tunnel. Ready to bolt it facing south?',
          choices: [
            { label: 'Bolt south', next: 'complete' },
            { label: 'Check angle', next: 'retry' },
          ],
        },
        complete: {
          speaker: 'PATHFINDER',
          text: 'Locked tight against the ridge wind, {PLAYER}! Take this Max Jump Start for the Grand Terminus ahead.',
          set: 'specialErrandSummitSwitchbacksComplete',
          give: { item: 'maxjumpstart', count: 1, text: '{PLAYER} received a MAX JUMP START!' },
          end: true,
        },
        decline: {
          speaker: 'PATHFINDER',
          text: 'No hurry. Enjoy the high-altitude view and stop by whenever you have a spare moment.',
          end: true,
        },
        retry: {
          speaker: 'PATHFINDER',
          text: 'Sight down the ridge line once more and tell me when you are ready to bolt the post.',
          end: true,
        },
      },
      doneDialogue: {
        start: {
          speaker: 'PATHFINDER',
          text: 'The summit reflector is gleaming across the switchbacks, {PLAYER}. Give the Grand Terminus your best!',
          end: true,
        },
      },
    },
  };

  add('VoltageValley', { id: 'vvGuide', sprite: 'worker', look: { hatCol: '#e8c040', shirt: '#3a78c8' }, x: 5, y: 7, dir: 'down', move: 'look',
    text: 'Voltage Valley sits off Route 3 where the old overhead feeders hum. Electric trains gather in the tall grass along the plaza.' });
  add('VoltageValley', { id: 'vvLinekeeper', sprite: 'aide', look: { shirt2: '#e8c040' }, x: 14, y: 7, dir: 'down', move: 'still',
    talk: makeSpecialErrandTalk(SPECIAL_ERRANDS.VoltageValley) });
  add('VoltageValley', { id: 'vvTech', sprite: 'clerk', x: 13, y: 12, dir: 'left', move: 'still',
    trainer: { id: 'vvTech', cls: 'LINE TECH', name: 'DARIUS', sight: 4, prize: 34, party: [[125, 20], [134, 21], [136, 22]],
      intro: 'Voltage check! Nobody inspects the valley feeders without testing their circuit first.',
      defeat: 'Clean voltage! Your consist handled every surge I threw.',
      post: 'Keep insulated couplings handy whenever you explore the valley sidings.' } });

  add('WhistlestopForest', { id: 'wfGuide', sprite: 'bugkid', look: { shirt: '#4a8a4a' }, x: 14, y: 7, dir: 'down', move: 'look',
    text: 'Whistlestop Forest hides old timber sidings west of Route 4. Listen for whistles in the pines.' });
  add('WhistlestopForest', { id: 'wfForester', sprite: 'worker', look: { hatCol: '#4a8a4a', shirt: '#5a7a4a' }, x: 5, y: 7, dir: 'down', move: 'still',
    talk: makeSpecialErrandTalk(SPECIAL_ERRANDS.WhistlestopForest) });
  add('WhistlestopForest', { id: 'wfRanger', sprite: 'lass', look: { hair: '#4a6a3a', shirt: '#5a8a4a' }, x: 6, y: 12, dir: 'right', move: 'still',
    trainer: { id: 'wfRanger', cls: 'TIMBER RANGER', name: 'CLARA', sight: 4, prize: 38, party: [[81, 23], [19, 24], [101, 25]],
      intro: 'Pine needles make the forest rails slick! Let us see how your engines grip the grade.',
      defeat: 'Well driven! You rolled straight through my timber patrol.',
      post: 'Wild forest trains love the quiet clearings away from the main line.' } });

  add('HotSprings', { id: 'hsAttendant', sprite: 'nurse', x: 9, y: 6, dir: 'down', move: 'still',
    talk: function* (n) { yield* CD.town.nurse(n, { map: 'HotSprings', x: 9, y: 7 }); } });
  add('HotSprings', { id: 'hsStoker', sprite: 'conductor', look: { hatCol: '#8a4a3a', shirt: '#7a4a3a' }, x: 14, y: 7, dir: 'down', move: 'still',
    talk: makeSpecialErrandTalk(SPECIAL_ERRANDS.HotSprings) });
  add('HotSprings', { id: 'hsBather', sprite: 'fisher', look: { shirt: '#6a8aa8' }, x: 6, y: 12, dir: 'right', move: 'still',
    trainer: { id: 'hsBather', cls: 'SPRING KEEPER', name: 'KENJI', sight: 4, prize: 40, party: [[123, 25], [88, 26], [78, 27]],
      intro: 'Nothing tunes a boiler like mineral steam! Care for a warm-up match by the pools?',
      defeat: 'Steamed right past me! Go let the spring attendant top off your team.',
      post: 'Steamspring locals come west to these thermal pools whenever their engines run hot.' } });

  add('IronMountainRange', { id: 'imGuide', sprite: 'worker', look: { hatCol: '#c8603a', shirt: '#6a5a4a' }, x: 5, y: 7, dir: 'down', move: 'look',
    text: 'Iron Mountain Range branches east off Route 5. Heavy ore haulers still patrol these switchback spurs.' });
  add('IronMountainRange', { id: 'imSurveyor', sprite: 'aide', look: { shirt2: '#c8603a' }, x: 14, y: 7, dir: 'down', move: 'still',
    talk: makeSpecialErrandTalk(SPECIAL_ERRANDS.IronMountainRange) });
  add('IronMountainRange', { id: 'imMiner', sprite: 'conductor', look: { hatCol: '#5a5a6a', shirt: '#6a5a4a' }, x: 13, y: 12, dir: 'left', move: 'still',
    trainer: { id: 'imMiner', cls: 'ORE HAULER', name: 'BRUNO', sight: 4, prize: 44, party: [[44, 30], [82, 31], [114, 32]],
      intro: 'Granite grades separate workhorses from commuters! Show me your pulling power.',
      defeat: 'Iron-clad run! My mountain consist could not slow you down.',
      post: 'The tall grass between the rock spurs shelters tough mountain trains.' } });

  add('OrbitalRailport', { id: 'orGuide', sprite: 'aide', look: { shirt2: '#4a7ab0' }, x: 5, y: 13, dir: 'right', move: 'look',
    text: 'Welcome to Orbital Railport above Maglev Heights. High-speed maglev prototypes test along these elevated pads.' });
  add('OrbitalRailport', { id: 'orController', sprite: 'clerk', look: { shirt: '#4a7ab0' }, x: 14, y: 13, dir: 'left', move: 'still',
    talk: makeSpecialErrandTalk(SPECIAL_ERRANDS.OrbitalRailport) });
  add('OrbitalRailport', { id: 'orPilot', sprite: 'lass', look: { hair: '#3a6ab0', shirt: '#7aa8d8' }, x: 13, y: 6, dir: 'left', move: 'still',
    trainer: { id: 'orPilot', cls: 'SKY PILOT', name: 'LYRA', sight: 4, prize: 48, party: [[116, 34], [32, 35], [103, 36]],
      intro: 'Launch clearance granted! Let us race at full maglev velocity on the railport deck.',
      defeat: 'Outpaced on my own launch pad! Your timing is razor sharp.',
      post: 'Take the south shuttle pad whenever you want to return to Maglev Heights.' } });

  add('SignalSpire', { id: 'ssSpireGuide', sprite: 'oldman', look: { shirt: '#4a3a5a' }, x: 5, y: 13, dir: 'right', move: 'look',
    text: 'Signal Spire overlooks Ghost Rail Graveyard. Lanterns up here still blink for long-retired midnight expresses.' });
  add('SignalSpire', { id: 'ssLampman', sprite: 'worker', look: { hatCol: '#6a5a8a', shirt: '#4a3a5a' }, x: 14, y: 13, dir: 'left', move: 'still',
    talk: makeSpecialErrandTalk(SPECIAL_ERRANDS.SignalSpire) });
  add('SignalSpire', { id: 'ssWatcher', sprite: 'granny', look: { shirt: '#5a4a7a' }, x: 6, y: 6, dir: 'right', move: 'still',
    trainer: { id: 'ssWatcher', cls: 'SIGNAL KEEPER', name: 'MORGAN', sight: 4, prize: 50, party: [[41, 38], [50, 39], [42, 40]],
      intro: 'A phantom semaphore just dropped! Answer its challenge before you climb any higher.',
      defeat: 'Your courage kept the lamps steady. The spire respects a fearless conductor.',
      post: 'Old stories say legendary ghost trains pass beneath this tower at dusk.' } });

  add('SunsetDesert', { id: 'sdGuide', sprite: 'sailor', look: { hatCol: '#c88040', stripes: '#c88040' }, x: 5, y: 7, dir: 'down', move: 'look',
    text: 'Sunset Desert stretches east from Route 7. The red dunes hide wild late-game trains built for dry heat.' });
  add('SunsetDesert', { id: 'sdProspector', sprite: 'fisher', look: { shirt: '#a86a3a' }, x: 14, y: 7, dir: 'down', move: 'still',
    talk: makeSpecialErrandTalk(SPECIAL_ERRANDS.SunsetDesert) });
  add('SunsetDesert', { id: 'sdScout', sprite: 'grunt', look: { shirt: '#8a5a3a', shirt2: '#e8c040' }, x: 13, y: 12, dir: 'left', move: 'still',
    trainer: { id: 'sdScout', cls: 'SAND SCOUT', name: 'ZARA', sight: 4, prize: 54, party: [[20, 42], [84, 43], [26, 45]],
      intro: 'No shade out on the dune spur! Let us see if your engines overheat.',
      defeat: 'Cool as midnight sand! You handled the desert heat without blinking.',
      post: 'Follow the west tracks back to Route 7 whenever your water tanks run low.' } });

  add('TurbinePowerhouse', { id: 'tpGuide', sprite: 'aide', look: { shirt2: '#5a8a3a' }, x: 5, y: 12, dir: 'right', move: 'look',
    text: 'Turbine Powerhouse backs up Nuclear Station. Every coil in here hums at peak load.' });
  add('TurbinePowerhouse', { id: 'tpTechnician', sprite: 'clerk', look: { shirt: '#5a8a4a' }, x: 14, y: 12, dir: 'left', move: 'still',
    talk: makeSpecialErrandTalk(SPECIAL_ERRANDS.TurbinePowerhouse) });
  add('TurbinePowerhouse', { id: 'tpEngineer', sprite: 'worker', look: { hatCol: '#e8c040', shirt: '#4a7a4a' }, x: 13, y: 6, dir: 'left', move: 'still',
    trainer: { id: 'tpEngineer', cls: 'GRID ENGINEER', name: 'VICTOR', sight: 4, prize: 56, party: [[106, 45], [79, 46], [47, 47]],
      intro: 'Safety drill on the turbine floor! Show me a team that can withstand full output.',
      defeat: 'Output balanced! You have the discipline of a chief engineer.',
      post: 'Head south through the service gate to return to Nuclear Station.' } });

  add('RadioactiveCaves', { id: 'rcGuide', sprite: 'worker', look: { hatCol: '#7aaa4a', shirt: '#4a5a4a' }, x: 5, y: 10, dir: 'right', move: 'look',
    text: 'Radioactive Caves wind beneath Nuclear Station. Rare cavern trains like Goldrusher and Bellringer dwell in the brush.' });
  add('RadioactiveCaves', { id: 'rcGeologist', sprite: 'aide', look: { shirt2: '#7aaa4a' }, x: 14, y: 10, dir: 'left', move: 'still',
    talk: makeSpecialErrandTalk(SPECIAL_ERRANDS.RadioactiveCaves) });
  add('RadioactiveCaves', { id: 'rcDelver', sprite: 'fisher', look: { shirt: '#5a7a5a' }, x: 6, y: 6, dir: 'right', move: 'still',
    trainer: { id: 'rcDelver', cls: 'CAVERN SCOUT', name: 'ELENA', sight: 4, prize: 58, party: [[83, 46], [133, 47], [47, 48]],
      intro: 'Hear that chime echoing off the ore walls? My cavern team is ready to roll!',
      defeat: 'What a resonance! You read every tunnel turn.',
      post: 'Search the tall cavern moss if you want to add Goldrusher or Bellringer to your roster.' } });

  add('FrozenTundra', { id: 'ftGuide', sprite: 'granny', look: { shirt: '#5a7aa8' }, x: 14, y: 6, dir: 'down', move: 'look',
    text: 'Frozen Tundra lies west of Route 8. Bitter crosswinds test every axle bound for the summit.' });
  add('FrozenTundra', { id: 'ftSpotter', sprite: 'sailor', look: { hatCol: '#4a7ab0', stripes: '#4a7ab0' }, x: 5, y: 6, dir: 'down', move: 'still',
    talk: makeSpecialErrandTalk(SPECIAL_ERRANDS.FrozenTundra) });
  add('FrozenTundra', { id: 'ftTracker', sprite: 'conductor', look: { hatCol: '#3a5a8a', shirt: '#4a6a9a' }, x: 6, y: 12, dir: 'right', move: 'still',
    trainer: { id: 'ftTracker', cls: 'FROST TRACKER', name: 'OLAF', sight: 4, prize: 60, party: [[74, 48], [38, 49], [90, 51]],
      intro: 'Tracks stay frozen solid out here! Prove your consist can cut through the drift.',
      defeat: 'Clean sweep through the snowbank! You are ready for Monorail Mountaintop.',
      post: 'Head east back to Route 8 when you are ready to climb to the final gym.' } });

  add('SummitSwitchbacks', { id: 'swGuide', sprite: 'conductor', look: { hatCol: '#4a7ab0', shirt: '#3a5a8a' }, x: 5, y: 10, dir: 'right', move: 'look',
    text: 'Summit Switchbacks carve through the ridge beside Monorail Mountaintop. Toughest cave trains train right here.' });
  add('SummitSwitchbacks', { id: 'swPathfinder', sprite: 'worker', look: { hatCol: '#4a7ab0', shirt: '#5a7aa8' }, x: 14, y: 10, dir: 'left', move: 'still',
    talk: makeSpecialErrandTalk(SPECIAL_ERRANDS.SummitSwitchbacks) });
  add('SummitSwitchbacks', { id: 'swAce', sprite: 'sailor', look: { hatCol: '#4a7ab0', stripes: '#4a7ab0' }, x: 13, y: 6, dir: 'left', move: 'still',
    trainer: { id: 'swAce', cls: 'SWITCHBACK ACE', name: 'REN', sight: 4, prize: 68, party: [[83, 52], [133, 53], [39, 55]],
      intro: 'Every champion tests their brakes on the Summit Switchbacks first! Show me your best.',
      defeat: 'Unstoppable climb! You are more than ready for the Grand Terminus.',
      post: 'Return south to Monorail Mountaintop whenever you are ready for Terminus Tunnel.' } });

  // ---------- TerminusTunnel endgame gauntlet (briefing scout + 4 elite trainers, Lv 54-58) ----------
  add('TerminusTunnel', { id: 'ttScout', sprite: 'aide', look: { shirt2: '#c8603a' }, x: 8, y: 15, dir: 'right', move: 'look',
    text: 'Hold steady, Conductor! Four elite gauntlet veterans guard the climb to Grand Terminus Lobby. Check the side pockets for emergency supplies.' });
  add('TerminusTunnel', { id: 'ttVanguard', sprite: 'conductor', look: { hatCol: '#7a3a2a', shirt: '#7a3a2a' }, x: 13, y: 13, dir: 'left', move: 'still',
    trainer: { id: 'ttVanguard', cls: 'TUNNEL VANGUARD', name: 'GRANT', sight: 4, prize: 72, party: [[54, 54], [143, 54], [150, 55]],
      intro: 'First checkpoint of Terminus Tunnel! Show me your eight badges were earned on iron rails.',
      defeat: 'Heavy pulling power! You cleared the southern approach.',
      post: 'The veterans further up the grade hit even harder. Keep your recovery supplies close.' } });
  add('TerminusTunnel', { id: 'ttMarshal', sprite: 'lass', look: { hair: '#3a6ab0', shirt: '#5a7ab0' }, x: 6, y: 11, dir: 'right', move: 'still',
    trainer: { id: 'ttMarshal', cls: 'LINE MARSHAL', name: 'IRIS', sight: 4, prize: 76, party: [[72, 55], [130, 55], [148, 56]],
      intro: 'High-voltage clearance test! Only express-grade teams pass the mid-tunnel switch.',
      defeat: 'Blistering speed! My maglev express could not hold the inside track.',
      post: 'You are halfway to the Grand Terminus doors. Stay sharp on every turn.' } });
  add('TerminusTunnel', { id: 'ttWarden', sprite: 'worker', look: { hatCol: '#4a7a4a', shirt: '#3a5a4a' }, x: 13, y: 9, dir: 'left', move: 'still',
    trainer: { id: 'ttWarden', cls: 'CORE WARDEN', name: 'MALCOLM', sight: 4, prize: 80, party: [[64, 56], [149, 56], [151, 57]],
      intro: 'Reactor output at maximum! Let us see if your engines survive the upper tunnel.',
      defeat: 'Containment breached! You handled full-scale endgame pressure.',
      post: 'One last veteran stands between you and the Grand Terminus concourse.' } });
  add('TerminusTunnel', { id: 'ttAce', sprite: 'sailor', look: { hatCol: '#8a5230', stripes: '#8a5230' }, x: 6, y: 7, dir: 'right', move: 'still',
    trainer: { id: 'ttAce', cls: 'TERMINUS ACE', name: 'NADIA', sight: 4, prize: 88, party: [[146, 57], [147, 57], [150, 58]],
      intro: 'Final trial before the Grand Terminus doors! Give me a battle worthy of the Championship!',
      defeat: 'Magnificent run! The Grand Terminus Lobby awaits just north of here.',
      post: 'Step through the station doors ahead to heal, restock, and challenge the Elite Conductors.' } });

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
