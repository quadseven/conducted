// The story hubs of the towns on the line and the people who wait in them.
// Every line here is a placeholder: the hubs exist so the dialogue and quests
// written later have a room, a prop and somebody to talk to.
(function (CD) {
  'use strict';
  const W = CD.world, U = CD.ui;
  const map = id => W.maps[id];

  // Interactive railway side errands for the 6 town story hubs.
  // Each errand uses CD.story.runDialogue, stores completion in CD.state.flags,
  // and awards a one-time existing item from CD.items.
  function makeHubErrandTalk(errand) {
    return function* () {
      const st = CD.state || (CD.state = CD.freshState());
      if (!st.flags || typeof st.flags !== 'object') st.flags = {};
      if (!st.bag || typeof st.bag !== 'object') st.bag = {};
      if (st.flags[errand.flag]) {
        yield* CD.story.runDialogue(errand.doneDialogue, 'start');
        return;
      }
      if (errand.ready && !errand.ready(st)) {
        yield* CD.story.runDialogue(errand.notReadyDialogue, 'start');
        return;
      }
      yield* CD.story.runDialogue(errand.dialogue, 'start');
    };
  }

  const HUB_ERRANDS = {
    SteamspringMuseum: {
      flag: 'hubErrandSteamspringComplete',
      dialogue: {
        start: {
          speaker: 'CURATOR',
          text: 'The Train Museum holds two hundred years of steam. Our coast fossil prints need a fresh catalog entry. Care to help with the fossil survey?',
          choices: [
            { label: 'Help catalog', next: 'inspect' },
            { label: 'Not now', next: 'decline' },
          ],
        },
        inspect: {
          speaker: 'CURATOR',
          text: 'These prints show wide iron flanges from before rails were laid. Which display in this hall traces the old coast route in red ink?',
          choices: [
            { label: 'Old coast globe', next: 'complete' },
            { label: 'Need another look', next: 'retry' },
          ],
        },
        complete: {
          speaker: 'CURATOR',
          text: 'Sharp eye, {PLAYER}! Matching the prints to the red-ink coast globe completes our survey ledger. Take this coolant from our boiler room.',
          set: 'hubErrandSteamspringComplete',
          give: { item: 'burnheal', count: 2, text: '{PLAYER} received 2 COOLANT!' },
          end: true,
        },
        decline: {
          speaker: 'CURATOR',
          text: 'No hurry at all. The Big Boiler case and the fossil prints will wait whenever you have a spare moment.',
          end: true,
        },
        retry: {
          speaker: 'CURATOR',
          text: 'Take a stroll past the exhibits and check back when you are ready to sign the survey ledger.',
          end: true,
        },
      },
      doneDialogue: {
        start: {
          speaker: 'CURATOR',
          text: 'Thanks again for finishing our fossil survey, {PLAYER}. The coast-line ledger is finally complete.',
          end: true,
        },
      },
    },
    DieselModShop: {
      flag: 'hubErrandDieselComplete',
      ready: st => Array.isArray(st.party) && st.party.length > 0,
      notReadyDialogue: {
        start: {
          speaker: 'CHIEF TUNER',
          text: 'Bring a train in your consist and I will put it on the foundry dyno for a proper tune-up.',
          end: true,
        },
      },
      dialogue: {
        start: {
          speaker: 'CHIEF TUNER',
          text: 'Bring me a tired engine and I will give you a hungry one. Want to run a quick foundry tune-up check on your lead train?',
          choices: [
            { label: 'Run tune-up', next: 'bench' },
            { label: 'Maybe later', next: 'decline' },
          ],
        },
        bench: {
          speaker: 'CHIEF TUNER',
          text: 'Axle is true and pressure is climbing. Which valve timing profile should we lock in on the dyno?',
          choices: [
            { label: 'Steady torque', next: 'complete' },
            { label: 'Skip calibration', next: 'retry' },
          ],
        },
        complete: {
          speaker: 'CHIEF TUNER',
          text: 'Now listen to that purr! Steady torque keeps every bearing honest on long grades. Take these boiler tonics for the road.',
          set: 'hubErrandDieselComplete',
          give: { item: 'boilertonic', count: 2, text: '{PLAYER} received 2 BOILER TONIC!' },
          end: true,
        },
        decline: {
          speaker: 'CHIEF TUNER',
          text: 'Suit yourself. The lathe runs all shift if you change your mind.',
          end: true,
        },
        retry: {
          speaker: 'CHIEF TUNER',
          text: 'Fair enough -- no sense rushing a dyno run. Come back when you want those valves dialed in.',
          end: true,
        },
      },
      doneDialogue: {
        start: {
          speaker: 'CHIEF TUNER',
          text: 'Your consist is still humming clean from that foundry tune-up, {PLAYER}. Keep the grease warm.',
          end: true,
        },
      },
    },
    MaglevInstitute: {
      flag: 'hubErrandMaglevComplete',
      dialogue: {
        start: {
          speaker: 'METEOROLOGIST',
          text: 'Pressure is falling and the wind is turning north. Will you help calibrate our magnetic-ink storm plates before the front hits?',
          choices: [
            { label: 'Calibrate plates', next: 'calibrate' },
            { label: 'Not right now', next: 'decline' },
          ],
        },
        calibrate: {
          speaker: 'METEOROLOGIST',
          text: 'The barograph needle is dipping fast. How should we balance the catenary array for a northern gale?',
          choices: [
            { label: 'Ground north plate', next: 'complete' },
            { label: 'Hold off', next: 'retry' },
          ],
        },
        complete: {
          speaker: 'METEOROLOGIST',
          text: 'Readings are locked and steady! Grounding the north plate saved the whole skyway forecast. Please take this spare coil from our lab.',
          set: 'hubErrandMaglevComplete',
          give: { item: 'thunderstone', count: 1, text: '{PLAYER} received a SPARK COIL!' },
          end: true,
        },
        decline: {
          speaker: 'METEOROLOGIST',
          text: 'Understood. Mind the crosswinds on the skyway if the barometer keeps dropping.',
          end: true,
        },
        retry: {
          speaker: 'METEOROLOGIST',
          text: 'Good call to double-check the charts. Speak with me again when you are ready to calibrate.',
          end: true,
        },
      },
      doneDialogue: {
        start: {
          speaker: 'METEOROLOGIST',
          text: 'The magnetic storm plates are holding steady thanks to your calibration, {PLAYER}. Clear rails ahead.',
          end: true,
        },
      },
    },
    GhostSanctuary: {
      flag: 'hubErrandGhostComplete',
      dialogue: {
        start: {
          speaker: 'SANCTUARY KEEPER',
          text: 'The old singers still keep the evening watch for retired engines. Would you stay a moment to help tend the vigil lantern?',
          choices: [
            { label: 'Tend lantern', next: 'vigil' },
            { label: 'Another time', next: 'decline' },
          ],
        },
        vigil: {
          speaker: 'SANCTUARY KEEPER',
          text: 'The mist is thick over the sidings tonight. How shall we mark the dusk vigil for the trains resting here?',
          choices: [
            { label: 'Trim wick and bell', next: 'complete' },
            { label: 'Step back', next: 'retry' },
          ],
        },
        complete: {
          speaker: 'SANCTUARY KEEPER',
          text: 'A clear flame and a gentle bell -- the old freight cars answer with a quiet hush. Take these maintenance kits with our gratitude.',
          set: 'hubErrandGhostComplete',
          give: { item: 'fullheal', count: 2, text: '{PLAYER} received 2 FULL SERVICE!' },
          end: true,
        },
        decline: {
          speaker: 'SANCTUARY KEEPER',
          text: 'Walk gently through the sidings, conductor. The sanctuary doors stay open whenever you return.',
          end: true,
        },
        retry: {
          speaker: 'SANCTUARY KEEPER',
          text: 'Take your time. The vigil lantern burns quietly whenever you feel ready.',
          end: true,
        },
      },
      doneDialogue: {
        start: {
          speaker: 'SANCTUARY KEEPER',
          text: 'The evening lantern burns clear after our vigil, {PLAYER}. Every retired engine in the sidings rests easy tonight.',
          end: true,
        },
      },
    },
    NuclearLab: {
      flag: 'hubErrandNuclearComplete',
      dialogue: {
        start: {
          speaker: 'LEAD PHYSICIST',
          text: 'Keeping the core stable is the hardest job in Locomotia. Care to help verify today\'s reactor harmonic readout?',
          choices: [
            { label: 'Check harmonics', next: 'readout' },
            { label: 'Not now', next: 'decline' },
          ],
        },
        readout: {
          speaker: 'LEAD PHYSICIST',
          text: 'Every containment gauge is green and the chamber hums steadily. Which harmonic entry confirms a balanced core?',
          choices: [
            { label: 'Log A-flat hum', next: 'complete' },
            { label: 'Pause check', next: 'retry' },
          ],
        },
        complete: {
          speaker: 'LEAD PHYSICIST',
          text: 'Spot on! Steady A-flat means zero drift across the containment sphere. Take this reserve elixir from our lab locker.',
          set: 'hubErrandNuclearComplete',
          give: { item: 'steamelixir', count: 1, text: '{PLAYER} received a STEAM ELIXIR!' },
          end: true,
        },
        decline: {
          speaker: 'LEAD PHYSICIST',
          text: 'No problem. Keep your distance from the containment glass while the monitors cycle.',
          end: true,
        },
        retry: {
          speaker: 'LEAD PHYSICIST',
          text: 'Caution is always welcome in a reactor lab. Talk to me again when you are ready to log the reading.',
          end: true,
        },
      },
      doneDialogue: {
        start: {
          speaker: 'LEAD PHYSICIST',
          text: 'The harmonic log is signed and the reactor core remains steady at A-flat. Thank you for the assist, {PLAYER}.',
          end: true,
        },
      },
    },
    SummitStation: {
      flag: 'hubErrandSummitComplete',
      dialogue: {
        start: {
          speaker: 'SUMMIT KEEPER',
          text: 'Master Zen trains above the clouds, and the single monorail beam carries every dispatch. Will you verify our summit courier log?',
          choices: [
            { label: 'Sign dispatch', next: 'dispatch' },
            { label: 'Maybe later', next: 'decline' },
          ],
        },
        dispatch: {
          speaker: 'SUMMIT KEEPER',
          text: 'The stone counterweight hums in the snow. Confirm the final courier check before we seal the summit timetable.',
          choices: [
            { label: 'Verify balance', next: 'complete' },
            { label: 'Step away', next: 'retry' },
          ],
        },
        complete: {
          speaker: 'SUMMIT KEEPER',
          text: 'The beam is true and the summit courier log is sealed. Carry this reserve pack on your climb toward the Grand Terminus.',
          set: 'hubErrandSummitComplete',
          give: { item: 'maxjumpstart', count: 1, text: '{PLAYER} received a MAX JUMP START!' },
          end: true,
        },
        decline: {
          speaker: 'SUMMIT KEEPER',
          text: 'Rest your boots and listen to the beam in the snow. The dispatch ledger will be here.',
          end: true,
        },
        retry: {
          speaker: 'SUMMIT KEEPER',
          text: 'Patience keeps every monorail centered. Return whenever you wish to seal the courier log.',
          end: true,
        },
      },
      doneDialogue: {
        start: {
          speaker: 'SUMMIT KEEPER',
          text: 'Our summit courier log is sealed and balanced, {PLAYER}. May your rails stay steady above the clouds.',
          end: true,
        },
      },
    },
  };

  // The people in each story hub. The first stands behind the counter, the
  // second waits in the room.
  const HUBS = {
    VoltageSubstation: [
      { id: 'vcDispatcher', sprite: 'aide', x: 4, y: 4, dir: 'down', move: 'still',
        text: 'The Voltage Substation feeds every catenary wire from Route 2 to the valley. Engineer Spark rebuilt the main busbar himself.' },
      { id: 'vcTech', sprite: 'worker', x: 8, y: 6, dir: 'left', move: 'look',
        text: 'When an electric express pulls out of the yard, every gauge on this wall jumps at once. Best sound in the city.' },
    ],
    SteamspringMuseum: [
      { id: 'ssCurator', sprite: 'oldman', x: 4, y: 4, dir: 'down', move: 'still',
        talk: makeHubErrandTalk(HUB_ERRANDS.SteamspringMuseum) },
      { id: 'ssStudent', sprite: 'aide', x: 8, y: 6, dir: 'left', move: 'look',
        text: 'Fossil prints. An engine walked this coast before rails were ever laid. The museum keeps them in the back room.' },
    ],
    DieselModShop: [
      { id: 'ddTuner', sprite: 'worker', x: 4, y: 4, dir: 'down', move: 'still',
        talk: makeHubErrandTalk(HUB_ERRANDS.DieselModShop) },
      { id: 'ddBrawler', sprite: 'grunt', x: 8, y: 6, dir: 'left', move: 'look',
        text: 'Word is there is a fighting ring under the foundry. The foreman says there is not. The foreman also says the trains are clean.' },
    ],
    MaglevInstitute: [
      { id: 'mhScientist', sprite: 'aide', x: 4, y: 4, dir: 'down', move: 'still',
        talk: makeHubErrandTalk(HUB_ERRANDS.MaglevInstitute) },
      { id: 'mhAssistant', sprite: 'aide', look: { hair: '#8a6ab0' }, x: 8, y: 6, dir: 'left', move: 'look',
        text: 'The maps here are drawn in magnetic ink. Touch the wrong plate and the whole sky lights up.' },
    ],
    GhostSanctuary: [
      { id: 'ggKeeper', sprite: 'granny', x: 4, y: 4, dir: 'down', move: 'still',
        talk: makeHubErrandTalk(HUB_ERRANDS.GhostSanctuary) },
      { id: 'ggFinder', sprite: 'youngster', x: 8, y: 6, dir: 'left', move: 'look',
        text: 'I found a lantern in the sidings with a name on it. The name was scratched off. I did not scratch it off.' },
    ],
    NuclearLab: [
      { id: 'nsScientist', sprite: 'aide', x: 4, y: 4, dir: 'down', move: 'still',
        talk: makeHubErrandTalk(HUB_ERRANDS.NuclearLab) },
      { id: 'nsApprentice', sprite: 'youngster', x: 8, y: 6, dir: 'left', move: 'look',
        text: 'Doctor Atom says the reactor sings in A flat. I say it screams. We are not allowed to argue in front of it.' },
    ],
    SummitStation: [
      { id: 'mtMonk', sprite: 'oldman', x: 4, y: 4, dir: 'down', move: 'still',
        talk: makeHubErrandTalk(HUB_ERRANDS.SummitStation) },
      { id: 'mtPilgrim', sprite: 'youngster', x: 8, y: 6, dir: 'left', move: 'look',
        text: 'I came to see the Champion. They say the Champion does not come down. They say a lot of things.' },
    ],
  };
  for (const mapId of Object.keys(HUBS)) map(mapId).npcs = HUBS[mapId];

  // Their first appearance is an optional conversation, not a map blocker.
  // Keep the flag separate from trainer state so a loss remains retryable.
  function* steamPunkAct1(n) {
    const st = CD.state;
    if (st.flags.steamPunkAct1Complete) {
      yield* U.say('Ash, next time we bring a better timetable.', { speaker: 'CINDER' });
      return;
    }
    if (!['harbor', 'voltage', 'boiler'].every(b => st.badges.includes(b))) {
      yield* U.say('Nothing to see here. Just two perfectly ordinary railway enthusiasts.', { speaker: 'CINDER' });
      return;
    }
    yield* U.say('Ash, the challenger has three badges. Time to show them Team Steam Punk!', { speaker: 'CINDER' });
    yield* U.say('And this time, remember which end of the train is the front.', { speaker: 'ASH' });
    n.trainer = { id: 'steamPunkAct1', cls: 'TEAM STEAM PUNK', name: 'CINDER AND ASH', prize: 60,
      party: [[13, 18], [25, 18]], intro: 'Our engines will take the legendary rails!',
      defeat: 'Our plan has run out of steam!' };
    const result = yield* CD.encounters.fightTrainer(n, { noBlackout: true });
    n.trainer = null;
    if (result === 'win') st.flags.steamPunkAct1Complete = true;
  }
  map('DieselModShop').npcs.push(
    { id: 'cinder', sprite: 'grunt', x: 6, y: 6, dir: 'down', move: 'still', talk: steamPunkAct1 },
    { id: 'ash', sprite: 'grunt', x: 7, y: 6, dir: 'down', move: 'still', talk: steamPunkAct1 },
  );

  // Act 2 in GhostSanctuary: optional, non-blocking confrontation with Boss
  // Grease after Act 1 and the first five badges.
  const ACT2_BADGES = ['harbor', 'voltage', 'boiler', 'piston', 'levitation'];
  function* steamPunkAct2(n) {
    const st = CD.state;
    if (st.flags.steamPunkAct2Complete) {
      yield* U.say('Keep your precious ghost lantern. Next stop is the power plant, and you will not derail us there.', { speaker: 'BOSS GREASE' });
      return;
    }
    if (!st.flags.steamPunkAct1Complete || !ACT2_BADGES.every(b => st.badges.includes(b))) {
      yield* U.say('Just inspecting the old ghost-train lantern and rails. Come back when you have earned a real reputation on the line.', { speaker: 'BOSS GREASE' });
      return;
    }
    yield* U.say('Boss, that is the conductor who ruined our Diesel Den job!', { speaker: 'CINDER' });
    yield* U.say('Five badges and you still meddle. Old Iron\'s lantern and these rails belong to Team Steam Punk!', { speaker: 'BOSS GREASE' });
    n.trainer = { id: 'steamPunkAct2', cls: 'TEAM STEAM PUNK', name: 'BOSS GREASE', prize: 180,
      party: [[14, 36], [26, 37], [50, 39]], intro: 'Let us see if your engines survive full pressure!',
      defeat: 'Tch... my pressure gauges are blown!' };
    const result = yield* CD.encounters.fightTrainer(n, { noBlackout: true });
    n.trainer = null;
    if (result === 'win') st.flags.steamPunkAct2Complete = true;
  }
  map('GhostSanctuary').npcs.push(
    { id: 'bossGrease', sprite: 'grunt', look: { hatCol: '#1a1422', shirt: '#2a2028', shirt2: '#e08030', pants: '#1a1422' }, x: 6, y: 2, dir: 'down', move: 'still', talk: steamPunkAct2 },
    { id: 'cinderAct2', sprite: 'grunt', x: 7, y: 2, dir: 'down', move: 'still', talk: steamPunkAct2 },
  );

  // Act 3 finale in NuclearLab: optional, non-blocking showdown with Boss
  // Grease after Act 2 and the first six badges.
  const ACT3_BADGES = ['harbor', 'voltage', 'boiler', 'piston', 'levitation', 'specter'];
  function* steamPunkAct3(n) {
    const st = CD.state;
    const flags = st.flags || (st.flags = {});
    const badges = Array.isArray(st.badges) ? st.badges : [];
    if (flags.steamPunkAct3Complete) {
      yield* U.say('Our reactor siphon is dismantled for good. Team Steam Punk is hanging up its wrenches, conductor.', { speaker: 'BOSS GREASE' });
      return;
    }
    if (!flags.steamPunkAct2Complete || !ACT3_BADGES.every(b => badges.includes(b))) {
      yield* U.say('Authorized reactor inspection only. Settle our unfinished business at Ghost Rail Sanctuary and earn six badges first.', { speaker: 'BOSS GREASE' });
      return;
    }
    yield* U.say('Boss, the conductor followed us all the way to the Nuclear Lab!', { speaker: 'ASH' });
    yield* U.say('Right on time! One surge from this reactor core and Team Steam Punk will rule every main line in Locomotia!', { speaker: 'BOSS GREASE' });
    n.trainer = {
      id: 'steamPunkAct3', cls: 'TEAM STEAM PUNK', name: 'BOSS GREASE', prize: 320, ai: 'ace',
      party: [[15, 44], [27, 45], [51, 46], [30, 48]],
      intro: 'Full reactor output! Let us see if your engines can derail our grand finale!',
      defeat: 'No! The siphon breaker tripped -- our whole scheme is derailed!',
    };
    let result;
    try {
      result = yield* CD.encounters.fightTrainer(n, { noBlackout: true });
    } finally {
      n.trainer = null;
    }
    if (result === 'win') {
      flags.steamPunkAct3Complete = true;
      yield* U.say('Fine... we are done hijacking lines. Take this prototype coupler we stashed and keep the rails running clean.', { speaker: 'BOSS GREASE' });
      yield* CD.story.give('turbocouple', 1, '{PLAYER} received a TURBO COUPLE!');
    } else {
      yield* U.say('Hah! Reactor pressure stays ours! Patch up at Nuclear Depot if you dare try again.', { speaker: 'BOSS GREASE' });
    }
  }
  map('NuclearLab').npcs.push(
    { id: 'bossGreaseAct3', sprite: 'grunt', look: { hatCol: '#1a1422', shirt: '#2a2028', shirt2: '#e08030', pants: '#1a1422' }, x: 6, y: 2, dir: 'down', move: 'still', talk: steamPunkAct3 },
    { id: 'ashAct3', sprite: 'grunt', x: 7, y: 2, dir: 'down', move: 'still', talk: steamPunkAct3 },
  );

  // What each prop in a story hub has to say for itself.
  const HUB_PROPS = {
    VoltageSubstation: {
      Q: 'A load-monitor terminal scrolling line voltage across the eastern corridor.',
      Z: 'A transformer bank humming at a steady sixty cycles. The casing is warm to the touch.',
      G: 'A city grid globe traced in bright copper wire, linking the depot, gym and valley.',
      w: 'A copper-wound flywheel that smooths out power surges when heavy expresses start.',
      e: 'A scale model of the first electric railcar to climb out of Voltage Valley.',
    },
    SteamspringMuseum: {
      e: 'A model of the express that opened the coast line. The paint is chipped where children have poked it.',
      w: 'A driving wheel from Old Iron herself, if the curator is to be believed.',
      K: 'Ledgers of every engine that ran out of Steamspring, including the ones that never made it.',
      G: 'A globe with the old coast line drawn in red ink, before the line was rerouted.',
    },
    DieselModShop: {
      Z: 'A lathe the size of a barn. It turns an axle true enough to sing.',
      r: 'Crates of spare couplings, each one tagged with the engine it came off.',
      O: 'A barrel of the stuff the foundry calls its perfume.',
    },
    MaglevInstitute: {
      G: 'A globe wrapped in isobars. The needle follows the front.',
      w: 'An anemometer from the old summit station. It still reads, badly.',
      Z: 'The barograph, ticking away at the weather like a patient.',
      Q: 'A terminal of half-read forecasts, each one crossed out when it came true.',
    },
    GhostSanctuary: {
      K: 'Books of names, one page for every engine laid to rest here.',
      e: 'A mourning train, black-lacquered, with its headlamps dimmed.',
      w: 'A wheel from the last train that never left the graveyard.',
      r: 'Crates of offerings: coal oil, coal biscuits and coal for fires that are not lit.',
      O: 'A barrel of tar, kept for a ceremony nobody remembers.',
    },
    NuclearLab: {
      Q: 'A terminal of readings, all in a green that means nothing has gone wrong yet.',
      Z: 'The containment model, a glass sphere with a glow that never quite settles.',
      G: 'A globe with the reactor marked in the middle and the caves in red.',
    },
    SummitStation: {
      G: 'A globe with only one line on it: the beam, running straight to the top.',
      w: 'The summit counterweight, a wheel of polished stone.',
      c: 'A runner of blue carpet, kept clean for the day the Champion comes down.',
    },
  };
  for (const mapId of Object.keys(HUB_PROPS)) {
    const props = HUB_PROPS[mapId];
    map(mapId).interact = (x, y, cell) => (cell && props[cell.ch]) ? U.say(props[cell.ch]) : null;
  }

  // Field technique bonus stashes: each of the five interactable gym
  // techniques unlocks a one-time railway supply cache on an existing prop.
  const TECH_STASHES = [
    {
      mapId: 'CoalHarbor', x: 9, y: 6, ch: 'C',
      technique: 'CARGO PULL', flag: 'techCargoPull', item: 'superpotion', qty: 2,
      locked: 'A heavy ironbound freight crate. A train with CARGO PULL could haul it aside.',
      unlock: "{PLAYER}'s train used CARGO PULL to haul the crate aside and found 2 SUPER POTION!",
      done: 'The heavy freight crate has already been hauled aside.',
    },
    {
      mapId: 'DieselModShop', x: 5, y: 3, ch: 'Z',
      technique: 'TORQUE SHIFT', flag: 'techTorqueShift', item: 'boilertonic', qty: 2,
      locked: 'A seized axle locker sits beneath the lathe. A train with TORQUE SHIFT could wrench it open.',
      unlock: "{PLAYER}'s train used TORQUE SHIFT to wrench the locker open and found 2 BOILER TONIC!",
      done: 'The axle locker beneath the lathe is empty.',
    },
    {
      mapId: 'MaglevInstitute', x: 5, y: 3, ch: 'Z',
      technique: 'MAG LIFT', flag: 'techMagLift', item: 'heavycouple', qty: 1,
      locked: 'A magnetic lock seals the high-altitude supply pod. A train with MAG LIFT could float it free.',
      unlock: "{PLAYER}'s train used MAG LIFT to float the supply pod open and found HEAVY COUPLE!",
      done: 'The high-altitude supply pod has already been emptied.',
    },
    {
      mapId: 'NuclearLab', x: 5, y: 7, ch: 'Z',
      technique: 'REACTOR SURGE', flag: 'techReactorSurge', item: 'fulloverhaul', qty: 1,
      locked: 'A shielded containment cache sits unpowered. A train with REACTOR SURGE could energize its latch.',
      unlock: "{PLAYER}'s train used REACTOR SURGE to energize the latch and found FULL OVERHAUL!",
      done: 'The shielded containment cache has already been cleared.',
    },
    {
      mapId: 'SummitStation', x: 9, y: 3, ch: 'w',
      technique: 'SUMMIT CLIMB', flag: 'techSummitClimb', item: 'turbocouple', qty: 1,
      locked: 'A high-grade monorail winch holds a summit reserve pack. A train with SUMMIT CLIMB could hoist it down.',
      unlock: "{PLAYER}'s train used SUMMIT CLIMB to hoist the reserve pack and found TURBO COUPLE!",
      done: 'The summit reserve winch has already been hoisted.',
    },
  ];
  for (const stash of TECH_STASHES) {
    const m = map(stash.mapId);
    const prevInteract = m.interact;
    m.interact = (x, y, cell) => {
      if (cell && x === stash.x && y === stash.y && cell.ch === stash.ch) {
        return (function* () {
          const st = CD.state;
          const flags = st.flags || (st.flags = {});
          if (flags[stash.flag]) { yield* U.say(stash.done); return; }
          if (!Array.isArray(st.techniques) || !st.techniques.includes(stash.technique)) {
            yield* U.say(stash.locked);
            return;
          }
          const bag = st.bag || (st.bag = {});
          flags[stash.flag] = true;
          bag[stash.item] = (bag[stash.item] || 0) + stash.qty;
          CD.audio.jingle('item');
          yield* U.say(stash.unlock);
        })();
      }
      return prevInteract ? prevInteract(x, y, cell) : null;
    };
  }

  // Interactive outdoor street errands for the seven post-CoalHarbor towns.
  // Each errand reuses makeHubErrandTalk, persists completion in CD.state.flags,
  // and awards a one-time item from CD.items.
  const TOWN_ERRANDS = {
    VoltageCity: {
      flag: 'townErrandVoltageComplete',
      dialogue: {
        start: {
          speaker: 'LINE CREW',
          text: 'The plaza feeder line is buzzing after the morning express. Could you help check the junction breaker before rush hour?',
          choices: [
            { label: 'Check breaker', next: 'inspect' },
            { label: 'Not now', next: 'decline' },
          ],
        },
        inspect: {
          speaker: 'LINE CREW',
          text: 'Both copper busbars are warm, and the east feed is surging. Which switch balances the plaza circuit?',
          choices: [
            { label: 'Trip shunt relay', next: 'complete' },
            { label: 'Step back', next: 'retry' },
          ],
        },
        complete: {
          speaker: 'LINE CREW',
          text: 'Clean drop to sixty cycles! Good hands, {PLAYER}. Take these spare Expressballs from my service belt.',
          set: 'townErrandVoltageComplete',
          give: { item: 'greatball', count: 2, text: '{PLAYER} received 2 EXPRESSBALL!' },
          end: true,
        },
        decline: {
          speaker: 'LINE CREW',
          text: 'No rush. I will keep an eye on the voltage meter if you pass back through the square.',
          end: true,
        },
        retry: {
          speaker: 'LINE CREW',
          text: 'Smart to pause around live rail power. Talk to me again when you are ready to throw the relay.',
          end: true,
        },
      },
      doneDialogue: {
        start: {
          speaker: 'LINE CREW',
          text: 'The plaza feeder is humming smoothly since you balanced the shunt relay, {PLAYER}. Safe rails ahead!',
          end: true,
        },
      },
    },
    SteamspringVillage: {
      flag: 'townErrandSteamspringComplete',
      dialogue: {
        start: {
          speaker: 'WATER STOKER',
          text: 'The village standpipe feeds every steam boiler on this grade. Care to help bleed the air valve before the noon train arrives?',
          choices: [
            { label: 'Bleed valve', next: 'inspect' },
            { label: 'Maybe later', next: 'decline' },
          ],
        },
        inspect: {
          speaker: 'WATER STOKER',
          text: 'Steam pressure is whistling steady from the brass collar. How should we clear the line without scalding the platform?',
          choices: [
            { label: 'Quarter-turn vent', next: 'complete' },
            { label: 'Hold off', next: 'retry' },
          ],
        },
        complete: {
          speaker: 'WATER STOKER',
          text: 'Smooth as kettle mist! You have a natural touch for steam work, {PLAYER}. Keep this Boiler Core from our reserve locker.',
          set: 'townErrandSteamspringComplete',
          give: { item: 'boilercore', count: 1, text: '{PLAYER} received a BOILER CORE!' },
          end: true,
        },
        decline: {
          speaker: 'WATER STOKER',
          text: 'Take your time. The standpipe valve will wait while you stroll through the village.',
          end: true,
        },
        retry: {
          speaker: 'WATER STOKER',
          text: 'Better cautious than burned by live steam. Flag me down when you want to vent the line.',
          end: true,
        },
      },
      doneDialogue: {
        start: {
          speaker: 'WATER STOKER',
          text: 'That standpipe has been pouring clean pressure all afternoon thanks to you, {PLAYER}.',
          end: true,
        },
      },
    },
    DieselDen: {
      flag: 'townErrandDieselComplete',
      dialogue: {
        start: {
          speaker: 'YARD MECHANIC',
          text: 'A freight switcher dropped its coupling pin out by the foundry siding. Mind lending a hand to reset the yard jack?',
          choices: [
            { label: 'Help reset jack', next: 'inspect' },
            { label: 'Not right now', next: 'decline' },
          ],
        },
        inspect: {
          speaker: 'YARD MECHANIC',
          text: 'The drawbar is lined up with the bumper block. Which setting locks the heavy pin without shearing the collar?',
          choices: [
            { label: 'Low-gear lock', next: 'complete' },
            { label: 'Skip for now', next: 'retry' },
          ],
        },
        complete: {
          speaker: 'YARD MECHANIC',
          text: 'Solid clunk -- that pin will haul ore up Iron Mountain! Here, take this Turbo Cell I tuned in the shop.',
          set: 'townErrandDieselComplete',
          give: { item: 'turbocell', count: 1, text: '{PLAYER} received a TURBO CELL!' },
          end: true,
        },
        decline: {
          speaker: 'YARD MECHANIC',
          text: 'Fair enough. The foundry crew never runs short of heavy iron to wrestle.',
          end: true,
        },
        retry: {
          speaker: 'YARD MECHANIC',
          text: 'No harm double-checking the clearance. Speak up when you are ready to seat the pin.',
          end: true,
        },
      },
      doneDialogue: {
        start: {
          speaker: 'YARD MECHANIC',
          text: 'That switcher is back on the iron grade pulling clean, {PLAYER}. Boss Torque respects steady hands.',
          end: true,
        },
      },
    },
    MaglevHeights: {
      flag: 'townErrandMaglevComplete',
      dialogue: {
        start: {
          speaker: 'GUIDEWAY TECH',
          text: 'High crosswinds are drifting across the outdoor levitation deck. Will you help verify the guideway trim beacon?',
          choices: [
            { label: 'Verify beacon', next: 'inspect' },
            { label: 'Another time', next: 'decline' },
          ],
        },
        inspect: {
          speaker: 'GUIDEWAY TECH',
          text: 'The east rail coil is reading two millimeters low in this gust. Which trim profile keeps the shuttle deck level?',
          choices: [
            { label: 'Counter-flux trim', next: 'complete' },
            { label: 'Pause check', next: 'retry' },
          ],
        },
        complete: {
          speaker: 'GUIDEWAY TECH',
          text: 'Deck alignment locked to zero drift! Sky Captain Aria will notice that smooth glide. Take this Flux Magnet for your consist.',
          set: 'townErrandMaglevComplete',
          give: { item: 'fluxmagnet', count: 1, text: '{PLAYER} received a FLUX MAGNET!' },
          end: true,
        },
        decline: {
          speaker: 'GUIDEWAY TECH',
          text: 'Understood. Watch your footing near the skyway railings when the ridge wind picks up.',
          end: true,
        },
        retry: {
          speaker: 'GUIDEWAY TECH',
          text: 'Good instinct to check the gust gauge first. Come back when you want to trim the deck.',
          end: true,
        },
      },
      doneDialogue: {
        start: {
          speaker: 'GUIDEWAY TECH',
          text: 'The levitation deck is riding level even in the ridge gusts, {PLAYER}. Smooth flying up here.',
          end: true,
        },
      },
    },
    GhostRailGraveyard: {
      flag: 'townErrandGhostComplete',
      dialogue: {
        start: {
          speaker: 'YARD LAMPKEEPER',
          text: 'The fog off Signal Spire keeps snuffing our crossing lanterns. Would you help relight the east siding beacon?',
          choices: [
            { label: 'Relight beacon', next: 'inspect' },
            { label: 'Not tonight', next: 'decline' },
          ],
        },
        inspect: {
          speaker: 'YARD LAMPKEEPER',
          text: 'The glass globe is cold and dew-slick. How should we shield the flame so the yard mist leaves it burning?',
          choices: [
            { label: 'Close brass hood', next: 'complete' },
            { label: 'Wait a moment', next: 'retry' },
          ],
        },
        complete: {
          speaker: 'YARD LAMPKEEPER',
          text: 'There -- a warm amber beam right across the old points. Take these Jump Starts in case the mist slows your team.',
          set: 'townErrandGhostComplete',
          give: { item: 'revive', count: 2, text: '{PLAYER} received 2 JUMP START!' },
          end: true,
        },
        decline: {
          speaker: 'YARD LAMPKEEPER',
          text: 'No trouble at all. Keep to the main sleepers while the fog hangs low.',
          end: true,
        },
        retry: {
          speaker: 'YARD LAMPKEEPER',
          text: 'Take your breath. The crossing post will still be here when you are ready.',
          end: true,
        },
      },
      doneDialogue: {
        start: {
          speaker: 'YARD LAMPKEEPER',
          text: 'That east beacon has not flickered once since we closed the brass hood, {PLAYER}.',
          end: true,
        },
      },
    },
    NuclearStation: {
      flag: 'townErrandNuclearComplete',
      dialogue: {
        start: {
          speaker: 'PERIMETER INSPECTOR',
          text: 'Every outside coolant conduit gets a pressure check before shift change. Care to log the courtyard gauge with me?',
          choices: [
            { label: 'Log courtyard gauge', next: 'inspect' },
            { label: 'Not now', next: 'decline' },
          ],
        },
        inspect: {
          speaker: 'PERIMETER INSPECTOR',
          text: 'Coolant flow from Turbine Powerhouse reads green across the board. Which stamp clears the outdoor safety sheet?',
          choices: [
            { label: 'Seal green pass', next: 'complete' },
            { label: 'Double-check', next: 'retry' },
          ],
        },
        complete: {
          speaker: 'PERIMETER INSPECTOR',
          text: 'Inspection logged and sealed! Doctor Atom appreciates a sharp eye on the yard. Take this Full Overhaul from our kit.',
          set: 'townErrandNuclearComplete',
          give: { item: 'fulloverhaul', count: 1, text: '{PLAYER} received a FULL OVERHAUL!' },
          end: true,
        },
        decline: {
          speaker: 'PERIMETER INSPECTOR',
          text: 'All clear. Remember the station rules and keep clear of the cave portal unless your team is ready.',
          end: true,
        },
        retry: {
          speaker: 'PERIMETER INSPECTOR',
          text: 'Double-checking is standard protocol here. Talk to me again when you are ready to stamp the sheet.',
          end: true,
        },
      },
      doneDialogue: {
        start: {
          speaker: 'PERIMETER INSPECTOR',
          text: 'Courtyard coolant pressure is still holding green, {PLAYER}. Thanks for the clean log.',
          end: true,
        },
      },
    },
    MonorailMountaintop: {
      flag: 'townErrandSummitComplete',
      dialogue: {
        start: {
          speaker: 'BEAMWRIGHT',
          text: 'Rime ice builds fast on the summit monorail shoes. Would you help test the de-icing scraper before the next run?',
          choices: [
            { label: 'Test scraper', next: 'inspect' },
            { label: 'Maybe later', next: 'decline' },
          ],
        },
        inspect: {
          speaker: 'BEAMWRIGHT',
          text: 'The ridge wind is sharp, and the concrete beam is glazed white. Which pass clears the rail crown cleanly?',
          choices: [
            { label: 'Warm shoe sweep', next: 'complete' },
            { label: 'Step aside', next: 'retry' },
          ],
        },
        complete: {
          speaker: 'BEAMWRIGHT',
          text: 'Clean concrete from here to Terminus Tunnel! Take this Beam Prism -- Master Zen says good balance earns bright rails.',
          set: 'townErrandSummitComplete',
          give: { item: 'beamprism', count: 1, text: '{PLAYER} received a BEAM PRISM!' },
          end: true,
        },
        decline: {
          speaker: 'BEAMWRIGHT',
          text: 'Keep your collar up in this snow. I will keep the scraper warm by the plaza.',
          end: true,
        },
        retry: {
          speaker: 'BEAMWRIGHT',
          text: 'Take a moment to steady your footing on the snow. Speak with me again whenever you are ready.',
          end: true,
        },
      },
      doneDialogue: {
        start: {
          speaker: 'BEAMWRIGHT',
          text: 'The summit monorail crown is clear of ice thanks to your sweep, {PLAYER}. Best of luck beyond the north gate.',
          end: true,
        },
      },
    },
  };

  // Street characters outside each post-CoalHarbor town: each plaza hosts its
  // greeter, a local resident with railway lore or hints, and an outdoor errand.
  const TOWNS = {
    VoltageCity: [
      { id: 'vcGreeter', sprite: 'worker', x: 12, y: 7, dir: 'left',
        text: 'Welcome to Voltage City. The depot and mart are open down the plaza, and the substation keeps the whole eastern line lit.' },
      { id: 'vcSpotter', sprite: 'youngster', x: 5, y: 3, dir: 'down',
        text: 'If you head north onto Route 3, look for the eastern side track into Voltage Valley. Wild electric trains love the feeder towers there.' },
      { id: 'vcLineman', sprite: 'conductor', x: 16, y: 9, dir: 'left',
        talk: makeHubErrandTalk(TOWN_ERRANDS.VoltageCity) },
    ],
    SteamspringVillage: [
      { id: 'ssGreeter', sprite: 'granny', x: 7, y: 7, dir: 'down',
        text: 'Steam trains are the only ones with a heart, my mother always said. Conductor Ember would tell you the same, if you caught her between fittings.' },
      { id: 'ssHistorian', sprite: 'oldman', x: 5, y: 3, dir: 'right',
        text: 'The Train Museum sits just southwest of the square, and the Hot Springs lie through the west path whenever your consist needs warm water.' },
      { id: 'ssStoker', sprite: 'worker', x: 8, y: 13, dir: 'right',
        talk: makeHubErrandTalk(TOWN_ERRANDS.SteamspringVillage) },
    ],
    DieselDen: [
      { id: 'ddGreeter', sprite: 'worker', x: 12, y: 7, dir: 'left',
        text: 'Keep your hoods shut and your ears open. The foundry runs all night and the trains do not care for sleepers.' },
      { id: 'ddForeman', sprite: 'sailor', x: 5, y: 3, dir: 'down',
        text: 'Boss Torque tests every heavy freight consist inside the Piston Gym. Stock up on Boiler Tonics before you climb north toward Iron Mountain.' },
      { id: 'ddMechanic', sprite: 'worker', look: { hatCol: '#c8603a', shirt: '#4a5a6a' }, x: 16, y: 9, dir: 'left',
        talk: makeHubErrandTalk(TOWN_ERRANDS.DieselDen) },
    ],
    MaglevHeights: [
      { id: 'mhGreeter', sprite: 'aide', x: 7, y: 9, dir: 'down',
        text: 'Welcome to the Heights. Mind the gap. It is not a gap, it is four hundred metres of air, but it does not feel like one.' },
      { id: 'mhSpotter', sprite: 'lass', x: 15, y: 7, dir: 'down',
        text: 'The shuttle pad in the northwest corner runs straight up to Orbital Railport, and Skyline Observatory watches every storm front on the ridge.' },
      { id: 'mhEngineer', sprite: 'aide', look: { hair: '#5a7aa8' }, x: 16, y: 9, dir: 'left',
        talk: makeHubErrandTalk(TOWN_ERRANDS.MaglevHeights) },
    ],
    GhostRailGraveyard: [
      { id: 'ggGreeter', sprite: 'oldman', x: 12, y: 9, dir: 'left',
        text: 'Walk quiet past the sidings. The trains that rest here were not switched off. They were called in.' },
      { id: 'ggWatcher', sprite: 'granny', x: 8, y: 7, dir: 'right',
        text: 'Signal Spire rises beyond the northern siding pad. Phantom Conductor Raven still hears the bells ring when mist rolls off the tower.' },
      { id: 'ggLampkeeper', sprite: 'oldman', look: { shirt: '#5a4a6a' }, x: 16, y: 9, dir: 'left',
        talk: makeHubErrandTalk(TOWN_ERRANDS.GhostRailGraveyard) },
    ],
    NuclearStation: [
      { id: 'nsGreeter', sprite: 'aide', x: 17, y: 11, dir: 'left',
        text: 'Station rules: no running, no shouting, and no touching anything that glows.' },
      { id: 'nsMonitor', sprite: 'worker', x: 8, y: 7, dir: 'right',
        text: 'Turbine Powerhouse sits off the north yard, and the east portal drops straight into Radioactive Caves. Check your supplies at the depot first.' },
      { id: 'nsInspector', sprite: 'aide', look: { shirt2: '#5a8a3a' }, x: 8, y: 13, dir: 'right',
        talk: makeHubErrandTalk(TOWN_ERRANDS.NuclearStation) },
    ],
    MonorailMountaintop: [
      { id: 'mtGreeter', sprite: 'granny', x: 12, y: 13, dir: 'left',
        text: 'I walked the whole line to see the summit. The view is worth every step of it.' },
      { id: 'mtClimber', sprite: 'fisher', x: 8, y: 9, dir: 'right',
        text: 'Summit Switchbacks branch off the northwest ridge, and only conductors holding all eight Rail Badges pass the inspector at the north gate.' },
      { id: 'mtBeamwright', sprite: 'conductor', x: 16, y: 9, dir: 'left',
        talk: makeHubErrandTalk(TOWN_ERRANDS.MonorailMountaintop) },
    ],
  };
  for (const town of Object.keys(TOWNS)) {
    const locals = TOWNS[town].map(npc => Object.assign({ move: 'look' }, npc));
    map(town).npcs = (map(town).npcs || []).concat(locals);
  }

  // Residents of the furnished Steamspring Village homes.
  map('SteamspringHomeA').npcs = [
    {
      id: 'ssHomeAResident', sprite: 'oldman', x: 3, y: 2, dir: 'down', move: 'look',
      text: 'The kettle never goes cold in West House. If your trains need rest outside the depot, walk west out of town to the Hot Springs.',
    },
  ];
  map('SteamspringHomeB').npcs = [
    {
      id: 'ssHomeBResident', sprite: 'lass', look: { hair: '#6a3a2a', shirt: '#5a8a7a' }, x: 4, y: 3, dir: 'down', move: 'look',
      text: 'My grandfather forged brass pressure gauges for the Steamspring line. That brass wheel on the wall still turns smooth as silk.',
    },
  ];

  // 8-badge Conductor Inspector gate at the north exit of MonorailMountaintop.
  function badgeList(st) { return (st && Array.isArray(st.badges)) ? st.badges : []; }
  function hasAllEightBadges(st) {
    const owned = badgeList(st);
    const required = CD.gyms && Array.isArray(CD.gyms.LIST) ? CD.gyms.LIST : [];
    return required.length > 0 && required.every(g => owned.includes(g.badge));
  }
  function badgeProgressCount(st) {
    const owned = badgeList(st);
    const required = CD.gyms && Array.isArray(CD.gyms.LIST) ? CD.gyms.LIST : [];
    return required.filter(g => owned.includes(g.badge)).length;
  }
  function* blockTerminusGate() {
    const count = badgeProgressCount(CD.state);
    const total = (CD.gyms && Array.isArray(CD.gyms.LIST)) ? CD.gyms.LIST.length : 8;
    const inspector = CD.overworld.npc('mtInspector');
    if (inspector) CD.overworld.faceToward(inspector, CD.ow.player);
    yield* U.say(
      `Hold it! Terminus Tunnel leads north to the Grand Terminus Championship. Only conductors with all ${total} Rail Badges may pass. You hold ${count} of ${total} badges. Earn every Stationmaster's badge first!`,
      { speaker: 'CONDUCTOR INSPECTOR' }
    );
    yield* CD.overworld.walk(CD.ow.player, ['down']);
  }
  map('MonorailMountaintop').npcs = (map('MonorailMountaintop').npcs || []).concat([
    {
      id: 'mtInspector', sprite: 'conductor', x: 8, y: 1, dir: 'right', move: 'still',
      talk: function* () {
        const st = CD.state || {};
        const flags = (st.flags && typeof st.flags === 'object') ? st.flags : {};
        if (!hasAllEightBadges(st)) {
          const count = badgeProgressCount(st);
          const total = (CD.gyms && Array.isArray(CD.gyms.LIST)) ? CD.gyms.LIST.length : 8;
          yield* U.say(
            `This north line enters Terminus Tunnel and leads to the Grand Terminus Championship. You have ${count} of ${total} Rail Badges. Collect all ${total} badges and I will clear your signal!`,
            { speaker: 'CONDUCTOR INSPECTOR' }
          );
          return;
        }
        if (flags.champion) {
          yield* U.say(
            'Welcome back, Champion {PLAYER}! The north signal into Terminus Tunnel is always green for you.',
            { speaker: 'CONDUCTOR INSPECTOR' }
          );
          return;
        }
        yield* U.say(
          'All eight Rail Badges verified! The signal into Terminus Tunnel is green. Good luck at the Grand Terminus Championship!',
          { speaker: 'CONDUCTOR INSPECTOR' }
        );
      },
    },
  ]);
  map('MonorailMountaintop').triggers = (map('MonorailMountaintop').triggers || []).concat([
    { x: 9, y: 1, cond: s => !hasAllEightBadges(s), script: blockTerminusGate },
    { x: 10, y: 1, cond: s => !hasAllEightBadges(s), script: blockTerminusGate },
    { x: 9, y: 0, cond: s => !hasAllEightBadges(s), script: blockTerminusGate },
    { x: 10, y: 0, cond: s => !hasAllEightBadges(s), script: blockTerminusGate },
  ]);
})(window.CD);
