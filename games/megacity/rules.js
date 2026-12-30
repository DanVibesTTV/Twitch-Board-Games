// Megacity Tycoon rulebook — the rules as data, for the Rules showcase (showcase/) and the rules
// presenter (!bg rules). R.local = the wording of Megacity Tycoon Standalone. Every number comes from DEFAULT_RULES merged with the picked
// mode's rules, so a balance change in logic.js updates the rulebook too. tests/megacity-rules.test.mjs
// fails when a square, card or council event has no rule text here.
//
// Text uses **bold** for emphasis. A chapter's focus names what the showcase highlights:
//   { squares: [i…], districts: [d…], types: ['food'…], all: true }

import { SQUARES, DISTRICTS, TYPES, TYPE_NAMES, TIER_NAMES, COM_NAMES, CARDS, COUNCIL, DEFAULT_RULES, DISTRICT_SQUARES, TYPE_SQUARES } from './logic.js';

const pct = (x) => `${Math.round(x * 100)}%`;
const times = (x) => `${x}×`;

// What each corner does, by corner id.
function cornerText(R) {
  const exchange = R.trading === 'exchange' || R.trading === 'both';
  return {
    payday: [
      `Every time you **pass or land** here you collect **${R.payday}**.`,
      `Passing Payday is also what moves the round counter on.`,
      ...(R.trading === 'payday' || R.trading === 'both' ? ['When you pass Payday on your own turn you may **offer a trade** in that build phase.'] : []),
    ],
    blackmarket: ['Draw a **Black Market** card: shady deals, mostly good for you, sometimes a bill.'],
    detention: [
      'Just visiting? Nothing happens.',
      `Sent here (Security Sweep, a third double in a row, or Curfew), you can **pay ${R.bail}**, use a **Bail Chip**, or **roll for a double**.`,
      `After ${R.detentionTurns} failed tries you wait one more round, then leave for free on your next turn.`,
    ],
    glitch: R.glitch
      ? [R.local
        ? 'The city glitches: the **rival in last place** picks one of three Glitch cards, and it happens to you. Any follow-up choice (where you land, who you swap with, heads or tails) is yours.'
        : 'The city glitches: **chat votes** between three Glitch cards, and the winning one happens to you.']
      : ['Glitch cards are off in this mode: nothing happens here.'],
    lounge: exchange
      ? ['**Property Exchange**: landing here lets you **offer a trade** to a rival in your build phase.']
      : ['**Rooftop Lounge**: a safe spot, nothing happens.'],
    directive: ['Draw a **Corp Directive** card: city-wide orders that hit every player.'],
    sweep: ['**Go straight to Detention Grid.** You do not pass Payday on the way.'],
    levy: [
      `Pay **${pct(R.levyRate)} of your cash** to the city (at least ${R.levyMin}).`,
      ...(R.permits ? ['Then you may **buy a district permit** for any district (price = that district\'s property price).'] : []),
    ],
  };
}

function goalText(R) {
  return R.maxRounds
    ? [`The game lasts **${R.maxRounds} rounds**. Whoever has the **highest net worth** at the end wins.`,
      `Net worth = cash + the price of your properties, apartments, type tiers${R.commercial ? ', commercial buildings, commercial permits' : ''} and district permits.`]
    : ['**Last player standing** wins: drive every rival into bankruptcy.',
      'If you cannot pay a debt even after selling everything, you are out, and whoever you owed collects what you had left.'];
}

function tradeText(R) {
  const where = { exchange: 'when you land on the **Property Exchange** (square 20)', payday: 'when you **pass Payday Uplink** on your turn', both: 'when you land on the **Property Exchange** (square 20) or pass **Payday Uplink**', off: null }[R.trading];
  if (!where) return ['Trading is off in this mode.'];
  return [
    `You can offer a trade ${where}.`,
    `A trade swaps **one of your properties for one of theirs**, with optional cash on top. The rival accepts or declines${R.touch ? ' (a human rival answers in the panel)' : R.local ? ' (a human rival takes the mouse to answer)' : ''}.`,
    'Properties in a district with apartments cannot be traded.',
    ...(!R.tradeCompletes ? ['A trade may not hand anyone the 4th property of a district.'] : []),
  ];
}

export function rulebook(rules = {}) {
  const R = { ...DEFAULT_RULES, ...rules };
  const corners = cornerText(R);
  const base = (price) => Math.round(price * R.baseFee);
  const cornerSq = (id) => SQUARES.find((q) => q.id === id).i;
  const mid = 3; // Neon Bazaar: a mid-priced district for examples
  const midPrice = DISTRICTS[mid].price;

  const chapters = [
    { id: 'goal', title: 'Goal', text: [`Megacity Tycoon is a property game on an octagonal neon city for 2–6 players. Everyone starts with **${R.startCash}** credits.`, ...goalText(R)], focus: { all: true } },
    {
      id: 'board', title: 'The board',
      text: ['40 squares: **8 districts** of 4 properties each, and **8 corner squares** between them.',
        'Districts get pricier clockwise, from The Rustline (60) to Crown Spire (350).'],
      focus: { squares: SQUARES.filter((q) => q.kind === 'corner').map((q) => q.i) },
    },
    {
      id: 'turn', title: 'Your turn',
      text: [R.touch ? '**Tap Roll** to roll two dice and move clockwise. Doubles let you roll again; a **third double** in a row sends you to Detention Grid.'
          : R.local ? '**Click Roll** (or press Space) to roll two dice and move clockwise. Doubles let you roll again; a **third double** in a row sends you to Detention Grid.'
          : '**Roll two dice** and move clockwise. Doubles let you roll again; a **third double** in a row sends you to Detention Grid.',
        'Land on an **unowned property** to buy it at its price, or pass.',
        'Land on a **rival\'s property** and you pay them its fee.',
        'Afterwards you get a **build phase**: build, upgrade, sell or trade, then end your turn.'],
      focus: { squares: [0] },
    },
    // touch (standalone): the mobile version's controls.
    ...(R.touch ? [{
      id: 'controls', title: 'Playing by touch',
      text: [
        'Everyone plays on this device: hand it over on each turn. The **panel** shows the players, whose turn it is and their choices.',
        '**Tap any square** to open its stat card: price, fees, owner, apartments and tiers. Tap the **✕** to close it.',
        'When you can do something with a square (buy it, build on it, sell it), its card has a **button** for that. The same choices are in the panel.',
        '**Save** keeps the game for later, **⚙** opens the settings, **?** opens these rules. The game also saves itself when you leave the app.',
        'Once **only bots are left** (every human is bankrupt), the rest of the game is simulated in a moment. Tap **Watch instead** to see the bots play it out.',
      ],
      focus: { all: true },
    }] : R.local ? [{
      id: 'controls', title: 'Playing with the mouse',
      text: [
        'Everyone plays at this screen and takes the mouse on their turn. The **side panel** on the right shows the players, whose turn it is and their choices.',
        'When squares on the board get a **numbered ring**, click one (or press its number) to choose it, for example the property you landed on to buy it. Hover any square to see its price and owner.',
        'In your **build phase**, click one of your squares for a small menu (build, sell …), or use the buttons in the panel. Click **End turn** when you are done.',
        'Keys: **Space** rolls, **1–9** press the numbered buttons. **Save** keeps the game for later, **⚙** (F10) opens the settings, **?** (F1) opens these rules.',
        'Once **only bots are left** (every human is bankrupt), the rest of the game is simulated in a moment and the results appear. Click **Watch instead** to see the bots play it out; **Skip to the results** simulates again.',
      ],
      focus: { all: true },
    }] : []),
    { id: 'payday', title: 'Payday Uplink', text: corners.payday, focus: { squares: [0] } },
    {
      id: 'districts', title: 'Districts',
      text: ['Each district has **one property of each type**, always in the same order: ' + TYPES.map((t) => `**${TYPE_NAMES[t]}**`).join(', ') + '.',
        'All four properties of a district cost the same.',
        'That gives you two ways to grow: **rule a district**, or **rule a type** across the city.'],
      focus: { districts: DISTRICTS.map((_, d) => d) },
    },
    {
      id: 'fees', title: 'Fees',
      text: [`A property's base fee is **${pct(R.baseFee)} of its price**: ${base(midPrice)} for a ${midPrice} property in ${DISTRICTS[mid].name}.`,
        'District control and type tiers raise it; both stack.'],
      focus: { squares: DISTRICT_SQUARES[mid] },
    },
    {
      id: 'district', title: 'District control',
      text: [
        `Own **all 4 properties** of a district${R.permits ? ' **and its district permit**' : ''} and its fees become **${times(R.fullDistrictMult)}**.`,
        ...(R.permits ? [`Permits are sold at the **City Levy** (square ${cornerSq('levy')}) and cost the district's property price. A Permit voucher card lets you buy one in any build phase.`] : []),
        `Now you can **build apartment towers**: each costs **${pct(R.aptCost)}** of the property price, up to 4 per property, built evenly across the district.`,
        `With 1–4 apartments a property charges ${R.aptMult.map(times).join(' / ')} its base fee.`,
        'Districts with apartments are safe from hostile takeovers.',
      ],
      focus: { districts: [mid], squares: R.permits ? [cornerSq('levy')] : [] },
    },
    {
      id: 'types', title: 'Type control',
      text: [
        'The same type sits at the same spot in every district. Collect one type across districts to unlock its **tiers**.',
        `Tier 1 / 2 / 3 need **${R.tierCounts.join(' / ')}** properties of that type and cost **${R.tierCosts.join(' / ')}**.`,
        `Each tier adds **+${R.tierBonus.join(' / +')}× base fee** to every property of that type you own.`,
        'Lose properties and your tier drops until you have enough again.',
      ],
      focus: { types: ['food'] },
    },
    ...(R.commercial ? [{
      id: 'commercial', title: 'Commercial buildings',
      text: [
        `From **tier 2** of a type, buy that type's **commercial permit** (**${R.comPermitCost}**) and build **one commercial building** on one of your squares of that type (**${R.comCosts[0]}**). At **tier 3** you may upgrade it once (**${R.comCosts[1]}**).`,
        `It multiplies that square's tier bonus: **${times(R.comMult[0])}**, upgraded **${times(R.comMult[1])}**.`,
        'The building belongs to the square. It stays when the square is sold, traded or taken over, and the price includes it.',
        'It only works for an owner with the type\'s commercial permit and tier 2 or more (the upgrade needs tier 3). Otherwise it stands idle until they get there.',
        `Food: ${COM_NAMES.food.join(', ')} · Cybernetics: ${COM_NAMES.cyber.join(', ')} · Data: ${COM_NAMES.data.join(', ')} · Transit: ${COM_NAMES.transit.join(', ')}.`,
      ],
      focus: { types: ['food'] },
    }] : []),
    {
      id: 'perks', title: 'Tier 3 perks',
      text: [
        `**${TIER_NAMES.food[2]}** (Food): rivals passing Payday pay you 10 per Food property you own.`,
        `**${TIER_NAMES.cyber[2]}** (Cybernetics): once per round, reroll your dice.`,
        R.dataPerk === 'pick' ? '**Network Dominance** (Data): draw two Black Market or Corp Directive cards and pick one.'
          : `**${TIER_NAMES.data[2]}** (Data): Payday Uplink pays you **double**: ${R.payday * 2}, or ${R.goldRushPayday * 2} during a Gold rush.`,
        `**${TIER_NAMES.transit[2]}** (Transit): land on your own Transit property and jump to any other one you own.`,
      ],
      focus: { types: [...TYPES] },
    },
    {
      id: 'takeover', title: 'Hostile takeovers',
      text: [
        `After paying a rival's fee you may **take the property over** for **${times(R.takeoverPremium)} its price**${R.commercial ? ' (a commercial building on it counts toward the price)' : ''}, paid to the owner.`,
        'Once per turn. Not in a district with apartments, and a property just taken over is protected through the next round.',
      ],
      focus: { squares: [DISTRICT_SQUARES[mid][1]] },
    },
    ...(R.stakes ? [{
      id: 'stakes', title: 'Stakes',
      text: [
        `Buy a **stake** in a rival for **${R.stakeCost}**: from then on you take **${Math.round(R.stakeShare * 100)}% of every fee they collect**${R.stakeScope === 'type' ? ' from one property type' : ''}, apartments and bonuses included. It comes out of their fee.`,
        `Stakes are sold at the **City Levy** (square ${cornerSq('levy')})${R.stakeFromRound ? `, and from **round ${R.stakeFromRound}** in any build phase` : ''}. One stake at a time.`,
        `After ${R.stakeMinRounds} rounds you may **switch** it to another rival for ${Math.round(R.stakeCost * R.stakeSwitchRate)} when you pass Payday Uplink.`,
        'A stake ends when either player goes bankrupt.',
      ],
      focus: { squares: [cornerSq('levy'), 0] },
    }] : []),
    {
      id: 'cards', title: 'Cards',
      text: ['**Black Market** (square 5) and **Corp Directive** (square 25) draw a card.',
        ...(R.glitch ? [R.local ? 'On **Glitch** (square 15) the rival in last place picks one of three Glitch cards for you.' : 'On **Glitch** (square 15) chat picks one of three Glitch cards for you.'] : [])],
      focus: { squares: [cornerSq('blackmarket'), cornerSq('directive'), ...(R.glitch ? [cornerSq('glitch')] : [])] },
    },
    {
      id: 'detention', title: 'Detention',
      text: [...corners.sweep, ...corners.detention.slice(1)],
      focus: { squares: [cornerSq('sweep'), cornerSq('detention')] },
    },
    {
      id: 'chat', title: R.local ? 'The city' : 'Chat and the city',
      text: R.local ? [
        ...(R.council ? ['Every round the **City Council** offers three events (rent caps, strikes, booms …) and the **player in last place** by net worth picks one. Ties take turns.'] : []),
        ...(R.wheel ? ['Every few rounds the **Backer Wheel** spins for a **double Payday**. The underdog has the best odds: the leader gets 1 ticket and each place below gets one more.'] : []),
        ...(!R.council && !R.wheel ? ['City events are off in this mode.'] : []),
      ] : [
        ...(R.council ? ['Every round the **City Council** offers three events and **chat votes** with !vote 1–3 (rent caps, strikes, booms …).'] : []),
        ...(R.wheel ? ['Viewers can **back a player** with !back <colour>. Every few rounds the **Backer Wheel** spins: the more backers, the better the odds of a **double Payday**.'] : []),
        ...(!R.council && !R.wheel ? ['Chat events are off in this mode.'] : []),
      ],
      focus: { all: true },
    },
    { id: 'trading', title: 'Trading', text: tradeText(R), focus: { squares: R.trading === 'payday' ? [0] : R.trading === 'off' ? [] : R.trading === 'both' ? [0, 20] : [20] } },
    {
      id: 'money', title: 'Raising cash',
      text: [`In your build phase you can **liquidate**: sell apartments or properties back to the bank for **${pct(R.sellRate)}**.`,
        'If you owe more than you have, you must sell until you can pay, or go bankrupt.',
        ...(R.rejoin ? [`Bankrupt seats can be retaken by a new player with ${R.rejoinCash} credits.`]
          : ['Bankruptcy is **final**: you are out for the rest of the game, and there is no way back in.'])],
      focus: {},
    },
  ];

  // Details for one square, for the info panel.
  function square(i) {
    const q = SQUARES[i];
    if (q.kind === 'corner') return { title: q.name, subtitle: `Corner · square ${i}`, text: corners[q.id] ?? [], table: null };
    const b = base(q.price);
    const d = DISTRICTS[q.district];
    const tier = (k) => b + b * R.tierBonus[k];
    return {
      title: q.name,
      subtitle: `${d.name} · ${TYPE_NAMES[q.type]} · square ${i}`,
      text: [],
      table: [
        ['Price', q.price],
        ['Base fee', b],
        [`District control${R.permits ? ' + permit' : ''}`, b * R.fullDistrictMult],
        ...R.aptMult.map((m, k) => [`${k + 1} apartment${k ? 's' : ''}`, b * m]),
        ...TIER_NAMES[q.type].map((n, k) => [`${n} (tier ${k + 1})`, `+${tier(k) - b}`]),
        ['Apartment cost', Math.round(q.price * R.aptCost)],
        ['Takeover cost', `${Math.round(q.price * R.takeoverPremium)}${R.commercial ? ' + 2× its building' : ''}`],
        ['Sells for', Math.round(q.price * R.sellRate)],
      ],
    };
  }

  function district(dIdx) {
    const d = DISTRICTS[dIdx];
    return {
      title: d.name,
      subtitle: `District ${dIdx + 1} of 8 · squares ${DISTRICT_SQUARES[dIdx][0]}–${DISTRICT_SQUARES[dIdx][3]}`,
      text: [`Properties cost **${d.price}** each: ${d.props.join(', ')}.`,
        R.permits ? `Permit: **${Math.round(d.price * R.permitCost)}**. Base fee ${base(d.price)}, ${base(d.price) * R.fullDistrictMult} with control, up to ${base(d.price) * R.aptMult[3]} with 4 apartments.`
          : `Base fee ${base(d.price)}, ${base(d.price) * R.fullDistrictMult} with control, up to ${base(d.price) * R.aptMult[3]} with 4 apartments.`],
      table: null,
    };
  }

  function type(t) {
    const k = TYPES.indexOf(t);
    return {
      title: TYPE_NAMES[t],
      subtitle: `Type · position ${k + 1} in every district`,
      text: [`Squares ${TYPE_SQUARES[t].join(', ')}.`],
      table: [...TIER_NAMES[t].map((n, j) => [`${n}`, `${R.tierCounts[j]} owned · ${R.tierCosts[j]} · +${R.tierBonus[j]}× base`]),
        ...(R.commercial ? COM_NAMES[t].map((n, j) => [n, `tier ${j + 2} · ${R.comCosts[j]} · tier bonus ${times(R.comMult[j])}`]) : [])],
    };
  }

  const cards = {
    'Black Market': Object.entries(CARDS.bm).filter(([id]) => (R.permits ? id !== 'permit' : id !== 'voucher')).map(([, t]) => t),
    'Corp Directive': Object.values(CARDS.corp),
    ...(R.glitch ? { Glitch: Object.values(CARDS.glitch) } : {}),
    ...(R.council ? { 'City Council': Object.values(COUNCIL).map((t) => t.replace('{district}', 'a district')) } : {}),
  };

  return { rules: R, chapters, square, district, type, cards, corners };
}
