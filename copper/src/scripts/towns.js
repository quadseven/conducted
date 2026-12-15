// The story hubs of the towns on the line and the people who wait in them.
// Every line here is a placeholder: the hubs exist so the dialogue and quests
// written later have a room, a prop and somebody to talk to.
(function (CD) {
  'use strict';
  const W = CD.world, U = CD.ui;
  const map = id => W.maps[id];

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
        text: 'The Train Museum. Two hundred years of steam, all under glass. Mind the case on your left, the Big Boiler cracked in the Great Derailment.' },
      { id: 'ssStudent', sprite: 'aide', x: 8, y: 6, dir: 'left', move: 'look',
        text: 'Fossil prints. An engine walked this coast before rails were ever laid. The museum keeps them in the back room.' },
    ],
    DieselModShop: [
      { id: 'ddTuner', sprite: 'worker', x: 4, y: 4, dir: 'down', move: 'still',
        text: 'Bring me a tired engine and I will give you a hungry one. That is the whole trade, and nobody else will tell you that.' },
      { id: 'ddBrawler', sprite: 'grunt', x: 8, y: 6, dir: 'left', move: 'look',
        text: 'Word is there is a fighting ring under the foundry. The foreman says there is not. The foreman also says the trains are clean.' },
    ],
    MaglevInstitute: [
      { id: 'mhScientist', sprite: 'aide', x: 4, y: 4, dir: 'down', move: 'still',
        text: 'Pressure falling, wind turning north. There will be a storm over the Heights before the light goes.' },
      { id: 'mhAssistant', sprite: 'aide', look: { hair: '#8a6ab0' }, x: 8, y: 6, dir: 'left', move: 'look',
        text: 'The maps here are drawn in magnetic ink. Touch the wrong plate and the whole sky lights up.' },
    ],
    GhostSanctuary: [
      { id: 'ggKeeper', sprite: 'granny', x: 4, y: 4, dir: 'down', move: 'still',
        text: 'The old singers still run the evening service. Come back at dusk and bring a lamp. We have candles, but they are not what you want.' },
      { id: 'ggFinder', sprite: 'youngster', x: 8, y: 6, dir: 'left', move: 'look',
        text: 'I found a lantern in the sidings with a name on it. The name was scratched off. I did not scratch it off.' },
    ],
    NuclearLab: [
      { id: 'nsScientist', sprite: 'aide', x: 4, y: 4, dir: 'down', move: 'still',
        text: 'The core is stable. That is the whole job, and it is the hardest job in Locomotia.' },
      { id: 'nsApprentice', sprite: 'youngster', x: 8, y: 6, dir: 'left', move: 'look',
        text: 'Doctor Atom says the reactor sings in A flat. I say it screams. We are not allowed to argue in front of it.' },
    ],
    SummitStation: [
      { id: 'mtMonk', sprite: 'oldman', x: 4, y: 4, dir: 'down', move: 'still',
        text: 'Master Zen trains above the clouds. Listen long enough and you can hear the beam hum in the snow.' },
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

  // The one person waiting outside each town, ready to be replaced by the
  // dialogue and quests that the towns still owe.
  const TOWNS = {
    VoltageCity: { id: 'vcGreeter', sprite: 'worker', x: 12, y: 7, dir: 'left',
      text: 'Welcome to Voltage City. The depot and mart are open down the plaza, and the substation keeps the whole eastern line lit.' },
    SteamspringVillage: { id: 'ssGreeter', sprite: 'granny', x: 7, y: 7, dir: 'down',
      text: 'Steam trains are the only ones with a heart, my mother always said. Conductor Ember would tell you the same, if you caught her between fittings.' },
    DieselDen: { id: 'ddGreeter', sprite: 'worker', x: 12, y: 7, dir: 'left',
      text: 'Keep your hoods shut and your ears open. The foundry runs all night and the trains do not care for sleepers.' },
    MaglevHeights: { id: 'mhGreeter', sprite: 'aide', x: 7, y: 9, dir: 'down',
      text: 'Welcome to the Heights. Mind the gap. It is not a gap, it is four hundred metres of air, but it does not feel like one.' },
    GhostRailGraveyard: { id: 'ggGreeter', sprite: 'oldman', x: 12, y: 9, dir: 'left',
      text: 'Walk quiet past the sidings. The trains that rest here were not switched off. They were called in.' },
    NuclearStation: { id: 'nsGreeter', sprite: 'aide', x: 17, y: 11, dir: 'left',
      text: 'Station rules: no running, no shouting, and no touching anything that glows.' },
    MonorailMountaintop: { id: 'mtGreeter', sprite: 'granny', x: 12, y: 13, dir: 'left',
      text: 'I walked the whole line to see the summit. The view is worth every step of it.' },
  };
  for (const town of Object.keys(TOWNS)) {
    const greeter = TOWNS[town];
    map(town).npcs = (map(town).npcs || []).concat([Object.assign({ move: 'look' }, greeter)]);
  }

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
