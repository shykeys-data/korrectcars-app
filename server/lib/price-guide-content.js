// Buying advice on the price guide pages (Dec 2026), so each guide reads as a full guide and not a bare price
// (AdSense turned the site down for thin content; the guides had 190 to 300 words each).
//
// Each guide page gets:
// - what that model year is: its generation, engines, gearboxes and what changed that year (YEARS);
// - what to check before paying, for that generation (GENS);
// - running costs and parts for the model (MODELS);
// - how its price compares with the other years we track (worked out from the guides themselves);
// - what moves a car up or down the range.
// Facts here are for the versions sold new in the US, where most tokunbo cars come from, and only what is widely
// documented (recalls, service campaigns, model changes). Keep it that way: no guessed figures.
const naira = (n) => '₦' + Number(n || 0).toLocaleString('en-NG');

// Per model: running costs and parts in Nigeria
const MODELS = {
  'Toyota Camry': {
    running: 'Camry parts are among the easiest to find in Nigeria. Every big spare-parts market stocks them, and any roadside mechanic knows the car. Servicing costs stay low, and the four-cylinder cars use far less fuel than the V6. That is why most Camrys on sale are four-cylinder.',
    resale: 'The Camry holds its value better than almost any other saloon in Nigeria, so you lose less when you sell it on.'
  },
  'Toyota Corolla': {
    running: 'The Corolla is the cheapest car on this list to keep on the road. Parts are everywhere, servicing is simple, and its small engines use little fuel. That makes it a favourite for first cars, ride-hailing and daily commutes.',
    resale: 'Corollas sell fast at any price point, so a clean one is easy to sell on.'
  },
  'Toyota Highlander': {
    running: 'Highlander parts are easy to find in Lagos and Abuja, and the V6 is a well-known engine for Nigerian mechanics. Expect higher fuel bills than a saloon, with seven seats and a 3.5L V6 to move.',
    resale: 'The Highlander is one of the most wanted family SUVs in Nigeria, so it resells well.'
  },
  'Toyota Sienna': {
    running: 'The Sienna shares its V6 with the Highlander and Camry, so engine parts are easy to find and mechanics know it well. Sliding-door motors and cables are the parts that cost most to fix.',
    resale: 'Families, schools, churches and shuttle businesses all buy Siennas, so there is always demand.'
  },
  'Toyota Venza': {
    running: 'The Venza shares engines with the Camry and Highlander, so engine parts are easy to find. Its large wheels need low-profile tyres that cost more than a Camry\'s.',
    resale: 'The Venza sells steadily as a comfortable crossover, though it has fewer buyers than the Highlander.'
  },
  'Toyota RAV4': {
    running: 'RAV4 parts are easy to find, and the 2.5L four-cylinder is cheaper on fuel than a V6 SUV. It sits higher than a saloon, which helps on bad roads.',
    resale: 'Demand for compact SUVs keeps RAV4 prices firm.'
  },
  'Lexus RX 350': {
    running: 'The RX 350 uses the same 3.5L V6 family as the Toyota Highlander and Camry V6, so engine parts are easy to find. Lexus-only parts such as lights, trim and electronics cost more. Budget for a mechanic with a proper diagnostic scanner.',
    resale: 'The RX 350 is the best-selling luxury SUV in Nigeria and holds its value well.'
  },
  'Lexus ES 350': {
    running: 'The ES 350 is built on Toyota saloon parts with a 3.5L V6, so it costs less to run than most luxury cars. Lexus-only trim and electronics cost more than Toyota parts.',
    resale: 'Buyers who want a quiet, comfortable saloon without German repair bills keep ES 350 demand steady.'
  },
  'Lexus GX 460': {
    running: 'The GX 460 is a body-on-frame SUV with a 4.6L V8 and full-time four-wheel drive, so fuel is its biggest running cost. It is tough on rough roads. The rear air suspension and its parts cost more than a normal SUV\'s springs.',
    resale: 'GX 460s are scarce and wanted by buyers who travel between states, so clean ones sell quickly.'
  },
  'Honda Accord': {
    running: 'Accord parts are easy to find in Nigeria, though fewer mechanics know Hondas as well as Toyotas. Use the oil grade in the owner\'s manual; Honda engines are fussier about it than older Toyotas.',
    resale: 'The Accord sells for less than a Camry of the same year, which makes it good value to buy but slower to sell.'
  },
  'Mercedes-Benz C300': {
    running: 'The C300 needs a workshop with a Mercedes diagnostic tool, and its parts cost more than Toyota or Lexus parts. Use the fuel and oil grades Mercedes recommends. Many cars run on run-flat tyres, which cost more to replace.',
    resale: 'C-Class prices drop faster than Toyota and Lexus prices, which is why a used one looks cheap next to a Camry.'
  },
  'Mercedes-Benz GLK 350': {
    running: 'The GLK 350 needs a workshop that knows Mercedes and has the right diagnostic tool. Parts cost more than for a Lexus RX, so budget for servicing before you buy.',
    resale: 'GLK prices fall faster than Lexus prices, so it costs less to buy but also sells for less later.'
  }
};

// Per generation: name, years, trims and what to check before paying
const GENS = [
  { m: 'Toyota Camry', from: 2007, to: 2011, name: 'sixth generation (XV40), the car Nigerians call "Muscle"', trims: 'CE, LE, SE, XLE and Hybrid',
    check: ['On 2.4L cars (2007 to 2009), check for oil burning: ask when the oil was last changed and how far the car has gone since, and look for blue smoke on start-up. Toyota extended the warranty on this engine for oil use.',
      'Look at the top of the dashboard. Many cars of this generation have a sticky or melting dash, and Toyota ran a programme to replace them.',
      'On the 3.5L V6, ask whether the VVT-i oil line (part rubber) has been replaced with the all-metal one under Toyota\'s service campaign.',
      'Test the gearbox from cold: it should shift smoothly with no flare between gears.'] },
  { m: 'Toyota Camry', from: 2012, to: 2017, name: 'seventh generation (XV50)', trims: 'L, LE, SE, XLE, XSE (from 2015) and Hybrid',
    check: ['Drive at a steady 40 to 70 km/h on a light throttle and feel for a shudder. Some owners report torque-converter shudder, which Toyota addressed with a software update.',
      'Check the screen, reverse camera and Bluetooth work; replacing the head unit is a common cost.',
      'Look for a matching service record and an untouched odometer. Clocked mileage is common on this generation in Nigeria.',
      'Check that the air conditioning blows cold on full fan within a minute.'] },
  { m: 'Toyota Camry', from: 2018, to: 2024, name: 'eighth generation (XV70)', trims: 'L, LE, SE, XLE, XSE, TRD (from 2020) and Hybrid',
    check: ['Ask whether the fuel pump recall work was done. Toyota recalled 2018 and 2019 Camrys, with many other Toyota and Lexus models, for a low-pressure fuel pump that can fail.',
      'The 8-speed automatic should shift smoothly; a jerky shift at low speed calls for a scan and a software check.',
      'Check the driver aids (lane departure, adaptive cruise) show no warnings. Front-camera or radar repairs after an accident are costly.',
      'Ask for the car\'s VIN history: many of these arrive after insurance write-offs in the US.'] },
  { m: 'Toyota Corolla', from: 2009, to: 2013, name: 'tenth generation (E140)', trims: 'Base, LE, S and XRS',
    check: ['Ask whether the accelerator pedal and floor mat recalls were done. The 2009 and 2010 Corolla were part of Toyota\'s large pedal recall.',
      'The 4-speed automatic should shift cleanly; slipping or late upshifts mean a tired gearbox.',
      'Check the water pump area for coolant leaks and the engine for a ticking noise when cold.',
      'Look under the car for rust and damage; many of these have lived a hard life.'] },
  { m: 'Toyota Corolla', from: 2014, to: 2019, name: 'eleventh generation (E170)', trims: 'L, LE, LE Eco, S and SE',
    check: ['Most cars of this generation have a CVT gearbox. It should pull smoothly with no whine, judder or slipping. Ask when the CVT fluid was last changed.',
      'Check the screen, reverse camera and Bluetooth on 2014 to 2016 cars, which are now ten years old or more.',
      'Look for signs of ride-hailing use: worn rear seats, a heavy-wear steering wheel and very high mileage for its age.',
      'Run a VIN check. Many E170 Corollas come in after accidents or floods in the US.'] },
  { m: 'Toyota Corolla', from: 2019, to: 2025, name: 'twelfth generation (E210)', trims: 'L, LE, SE, XLE, XSE and Hybrid',
    check: ['The CVT should feel smooth from a stop. SE and XSE cars use a CVT with a launch gear, which should engage with no clunk.',
      'Check that Toyota Safety Sense (lane keeping, automatic braking) shows no warnings; front sensors are costly after a knock.',
      'Make sure the touchscreen, Apple CarPlay and reverse camera all work.',
      'Run a VIN check for accident or flood history before you pay.'] },
  { m: 'Toyota Highlander', from: 2008, to: 2013, name: 'second generation (XU40)', trims: 'Base, Sport, SE, Limited and Hybrid',
    check: ['On 2008 to 2010 V6 cars, ask whether the VVT-i oil line has been replaced with the all-metal part under Toyota\'s service campaign; a burst line drains the engine oil.',
      'Check the air conditioning reaches the third row; the rear unit is easy to miss on a test drive.',
      'Test the third-row seats and the rear tailgate glass open and close properly.',
      'Feel for vibration under braking; heavy SUVs wear brake discs quickly on Nigerian roads.'] },
  { m: 'Toyota Highlander', from: 2014, to: 2019, name: 'third generation (XU50)', trims: 'LE, LE Plus, XLE, SE (from 2017), Limited, Platinum and Hybrid',
    check: ['On 2017 to 2019 cars, check that the engine stop-start works and the 8-speed gearbox shifts smoothly.',
      'Ask whether the fuel pump recall work was done on 2018 and 2019 cars.',
      'Check the screen, the rear entertainment screen if fitted, and all power seats.',
      'Look underneath for damage to the sump and exhaust, common on SUVs driven on rough roads.'] },
  { m: 'Toyota Sienna', from: 2011, to: 2020, name: 'third generation (XL30)', trims: 'L, LE, SE, XLE and Limited',
    check: ['Open and close both power sliding doors several times. Toyota recalled 2011 to 2016 Siennas because the sliding door could open while the van was moving, and door motors and cables wear out.',
      'Test the power tailgate and every row of seats, including the folding third row.',
      'On 2017 and later cars, the 8-speed gearbox should shift smoothly at low speed.',
      'Look for heavy commercial use: very high mileage, worn seats and many patched panels.'] },
  { m: 'Toyota Venza', from: 2009, to: 2015, name: 'first generation', trims: 'Base, LE, XLE and Limited',
    check: ['Check the tyres. The Venza runs on 19 or 20-inch wheels, and a full set of tyres costs more than for a Camry.',
      'Make sure the 6-speed automatic shifts cleanly with no slipping.',
      'Feel for vibration under braking; worn front discs are common on heavier crossovers.',
      'Check the large panoramic roof (if fitted) for leaks and stains on the headlining.'] },
  { m: 'Toyota RAV4', from: 2006, to: 2012, name: 'third generation (XA30)', trims: 'Base, Sport and Limited',
    check: ['From 2009 the four-cylinder is a 2.5L with a 4-speed automatic; it should shift without slipping.',
      'Check the rear door, which carries the spare wheel, opens and closes without sagging.',
      'On 4WD cars, listen for clunks from the rear when turning slowly.',
      'Look for rust and accident repairs; this generation is now old enough for both.'] },
  { m: 'Toyota RAV4', from: 2013, to: 2018, name: 'fourth generation (XA40)', trims: 'LE, XLE, SE, Limited, Platinum and Hybrid (from 2016)',
    check: ['The 6-speed automatic should shift smoothly. Feel for a shudder at steady low speeds.',
      'Check the power tailgate, screen and reverse camera work.',
      'On 2017 and 2018 cars, make sure Toyota Safety Sense shows no warnings.',
      'Run a VIN check for accident or flood history.'] },
  { m: 'Lexus RX 350', from: 2010, to: 2015, name: 'third generation (AL10)', trims: 'RX 350, RX 350 F Sport (from 2013) and RX 450h hybrid',
    check: ['Test the Remote Touch controller and screen; repairs to the screen and navigation unit are costly.',
      'Check the air conditioning blows cold from every vent, including the rear.',
      'Make sure the power tailgate, seats and sunroof all work.',
      'Ask for service records; the V6 is reliable when its oil is changed on time.'] },
  { m: 'Lexus RX 350', from: 2016, to: 2022, name: 'fourth generation (AL20)', trims: 'RX 350, RX 350 F Sport, RX 350L (from 2018) and RX 450h hybrid',
    check: ['The 8-speed gearbox should shift smoothly at low speed. A scan for stored fault codes takes minutes.',
      'Check every camera, sensor and the driver aids; repairs after a knock are costly.',
      'Look at the large front grille and headlamps for accident repairs. Lexus headlamps are expensive.',
      'Run a VIN check. Many RX 350s of this age arrive after insurance claims in the US.'] },
  { m: 'Lexus ES 350', from: 2013, to: 2018, name: 'sixth generation (XV60)', trims: 'ES 350 and ES 300h hybrid',
    check: ['The 6-speed automatic should shift smoothly with no flare.',
      'Test the screen, navigation and all power seats.',
      'Check the air conditioning blows cold on full fan within a minute.',
      'Ask for service records and run a VIN check for accident history.'] },
  { m: 'Lexus GX 460', from: 2010, to: 2023, name: 'second generation (J150)', trims: 'Base, Premium and Luxury',
    check: ['Check the rear air suspension: the car should sit level and stay level overnight. Leaking air bags are a common repair.',
      'On cars with KDSS, look for leaks from the system\'s cylinders and pipes.',
      'Ask for service records; the 4.6L V8 lasts a long time when serviced on time.',
      'Look underneath for damage from off-road use, and test the four-wheel-drive low range.'] },
  { m: 'Honda Accord', from: 2008, to: 2012, name: 'eighth generation', trims: 'LX, LX-P, EX, EX-L and the V6 models',
    check: ['Listen at a cold start: a brief rattle on the 2.4L engine points to a worn VTC actuator.',
      'On the V6, ask about oil use. Honda extended the warranty on some V6 Accords for oil burning linked to its cylinder shut-off system.',
      'Check the rear brake pads; many 2008 to 2010 cars wore them out quickly.',
      'The automatic should shift smoothly; Honda gearboxes of this age need regular fluid changes.'] },
  { m: 'Honda Accord', from: 2013, to: 2017, name: 'ninth generation', trims: 'LX, Sport, EX, EX-L, Touring and the V6 models',
    check: ['Most four-cylinder cars have a CVT. It should pull smoothly with no judder; Honda issued software updates for judder.',
      'Check the screens (many cars have two) and the reverse camera work.',
      'Ask when the CVT fluid was last changed.',
      'Run a VIN check for accident and flood history.'] },
  { m: 'Honda Accord', from: 2018, to: 2022, name: 'tenth generation', trims: 'LX, Sport, EX, EX-L, Touring and Hybrid',
    check: ['Most cars have a 1.5L turbo with a CVT; the 2.0L turbo comes with a 10-speed automatic. Both should feel smooth with no warning lights.',
      'Turbo engines need clean fuel and on-time oil changes. Ask for the service history.',
      'Check that Honda Sensing (lane keeping, automatic braking) shows no warnings.',
      'Run a VIN check; many of these arrive after insurance write-offs in the US.'] },
  { m: 'Mercedes-Benz C300', from: 2015, to: 2021, name: 'W205 generation', trims: 'C300 and C300 4MATIC (all-wheel drive)',
    check: ['Have a Mercedes workshop scan the car for stored faults before you pay. Warning lights on these cars can mean costly electronics.',
      'Check whether the car has run-flat tyres and what condition they are in.',
      'If the car has AIRMATIC air suspension, it should sit level and stay level.',
      'Ask for service records. Missed services hurt these engines far more than a Toyota\'s.'] },
  { m: 'Mercedes-Benz GLK 350', from: 2010, to: 2015, name: 'X204 generation', trims: 'GLK 350 and GLK 350 4MATIC',
    check: ['Have a Mercedes workshop scan the car for stored faults before you pay.',
      'Listen for a rattle on cold start and check for oil leaks around the engine.',
      'Make sure the 7-speed automatic shifts smoothly.',
      'Ask for service records; skipped services cost a lot later on these cars.'] }
];

// Per model year: what changed that year, or what that year is
const YEARS = {
  'Toyota Camry 2008': 'The 2008 Camry comes with a 2.4L four-cylinder or a 3.5L V6. Four-cylinder cars use a 5-speed automatic and the V6 a 6-speed. It has the original front and rear styling, before the 2010 update.',
  'Toyota Camry 2010': 'The 2010 Camry got the update most buyers look for. A new 2.5L four-cylinder with a 6-speed automatic replaced the 2.4L, and the front and rear styling changed. That is why 2010 and 2011 Muscle Camrys sell above 2007 to 2009 cars.',
  'Toyota Camry 2012': 'The 2012 Camry is the first year of the new shape, with the 2.5L four-cylinder or 3.5L V6, both with a 6-speed automatic. It has the early front end, before the bigger 2015 facelift.',
  'Toyota Camry 2014': 'The 2014 Camry is the last year of the early XV50 look, with the 2.5L four-cylinder or 3.5L V6 and a 6-speed automatic. It costs less than a 2015 car, which has the newer face and cabin.',
  'Toyota Camry 2016': 'The 2016 Camry has the 2015 facelift: a new front end, a better cabin and the sporty XSE trim. Engines stay the same, a 2.5L four-cylinder or 3.5L V6 with a 6-speed automatic.',
  'Toyota Camry 2018': 'The 2018 Camry is the first year of the new generation. It sits lower and wider, with a new 2.5L four-cylinder, an 8-speed automatic and Toyota Safety Sense as standard. Expect a big price step up from a 2017 car.',
  'Toyota Corolla 2010': 'The 2010 Corolla has a 1.8L four-cylinder, or a 2.4L in the XRS, with a 4-speed automatic on most cars. It is a simple, tough car that is now old enough for price to depend mainly on condition.',
  'Toyota Corolla 2014': 'The 2014 Corolla is the first year of the bigger E170 body, with more rear legroom and a 1.8L engine. Most cars have a CVT; the base L kept a 4-speed automatic.',
  'Toyota Corolla 2016': 'The 2016 Corolla carries the E170 body and 1.8L engine. It costs more than a 2014 car mainly because it is younger, not because it is different.',
  'Toyota Corolla 2018': 'The 2018 Corolla has the 2017 facelift with a new front end, and Toyota Safety Sense (automatic braking, lane departure warning) as standard.',
  'Toyota Corolla 2020': 'The 2020 Corolla saloon is the first year of the E210 generation. SE and XSE cars got a new 2.0L engine, and a Corolla Hybrid joined the range. Expect a clear price jump over a 2019 car.',
  'Toyota Highlander 2008': 'The 2008 Highlander is the first year of the bigger second generation, with a 3.5L V6 and a 5-speed automatic. A 2.7L four-cylinder only arrived in 2009.',
  'Toyota Highlander 2011': 'The 2011 Highlander has the facelift with a new front end. Buyers can find the 2.7L four-cylinder (front-wheel drive) or the 3.5L V6, plus a hybrid.',
  'Toyota Highlander 2013': 'The 2013 Highlander is the last year of the second generation. It costs less than a 2014, which brought the new body and a better cabin.',
  'Toyota Highlander 2015': 'The 2015 Highlander has the third-generation body, launched in 2014, with seats for eight. Most cars have the 3.5L V6 with a 6-speed automatic.',
  'Toyota Highlander 2019': 'The 2019 Highlander has the 2017 update: a new 3.5L V6 with stop-start, an 8-speed automatic and Toyota Safety Sense as standard. It is the last year before the 2020 redesign.',
  'Toyota Sienna 2011': 'The 2011 Sienna is the first year of the third generation. It came with a 2.7L four-cylinder or a 3.5L V6, front or all-wheel drive.',
  'Toyota Sienna 2014': 'The 2014 Sienna has the 3.5L V6 with a 6-speed automatic. It is the last year before the 2015 cabin update.',
  'Toyota Sienna 2017': 'The 2017 Sienna got a new 3.5L V6 with more power and an 8-speed automatic, and Toyota Safety Sense came in 2018.',
  'Toyota Venza 2010': 'The 2010 Venza comes with a 2.7L four-cylinder or a 3.5L V6, front or all-wheel drive, with a 6-speed automatic.',
  'Toyota Venza 2014': 'The 2014 Venza has the 2013 facelift with a new front end and updated screen. It is one of the last years before the Venza left the US market after 2015.',
  'Toyota RAV4 2012': 'The 2012 RAV4 is the last year of the third generation. It has a 2.5L four-cylinder with a 4-speed automatic, or a 3.5L V6, and the spare wheel on the rear door.',
  'Toyota RAV4 2016': 'The 2016 RAV4 has the facelift with a new front end, and the first RAV4 Hybrid. Engines are the 2.5L four-cylinder with a 6-speed automatic.',
  'Toyota RAV4 2018': 'The 2018 RAV4 is the last year of the fourth generation. Toyota Safety Sense is standard, and it costs less than a 2019, which brought the new generation.',
  'Lexus RX 350 2010': 'The 2010 RX 350 is the first year of the third generation, with a 3.5L V6 and a 6-speed automatic.',
  'Lexus RX 350 2013': 'The 2013 RX 350 has the facelift with the spindle grille, and the F Sport version arrived the same year.',
  'Lexus RX 350 2015': 'The 2015 RX 350 is the last year of the third generation, so it costs much less than a 2016, which brought a new body and an 8-speed automatic.',
  'Lexus RX 350 2016': 'The 2016 RX 350 is the first year of the fourth generation, with a new body, a stronger 3.5L V6 and an 8-speed automatic. Expect a large price step over a 2015.',
  'Lexus RX 350 2017': 'The 2017 RX 350 has the same body and drivetrain as the 2016, with Lexus Safety System+ standard from this year.',
  'Lexus ES 350 2013': 'The 2013 ES 350 is the first year of the sixth generation: longer, with more rear legroom, a 3.5L V6 and a 6-speed automatic.',
  'Lexus ES 350 2018': 'The 2018 ES 350 is the last year of the sixth generation, with the 2016 facelift. It costs less than a 2019, which brought a new body and an 8-speed automatic.',
  'Lexus GX 460 2013': 'The 2013 GX 460 has the 4.6L V8, 6-speed automatic and full-time four-wheel drive. It is the last year before the 2014 spindle-grille facelift.',
  'Lexus GX 460 2015': 'The 2015 GX 460 has the 2014 facelift with the spindle grille and LED lights, on the same 4.6L V8 and 6-speed automatic.',
  'Honda Accord 2008': 'The 2008 Accord is the first year of the eighth generation, with a 2.4L four-cylinder or a 3.5L V6. It is bigger than the car it replaced.',
  'Honda Accord 2014': 'The 2014 Accord has a 2.4L direct-injection four-cylinder with a CVT, or a 3.5L V6. It is the year before the 2016 facelift.',
  'Honda Accord 2018': 'The 2018 Accord is the first year of the tenth generation. The V6 is gone; cars have a 1.5L turbo with a CVT or a 2.0L turbo with a 10-speed automatic.',
  'Mercedes-Benz C300 2015': 'The 2015 C300 is the first US year of the W205 C-Class, with a 2.0L turbo four-cylinder and a 7-speed automatic.',
  'Mercedes-Benz C300 2017': 'The 2017 C300 has the 2.0L turbo four-cylinder with the newer 9-speed automatic.',
  'Mercedes-Benz C300 2019': 'The 2019 C300 has the facelift: a new 2.0L turbo engine with more power, new lights and a new digital cockpit option.',
  'Mercedes-Benz GLK 350 2012': 'The 2012 GLK 350 has the older 3.5L V6 and a 7-speed automatic, before the 2013 facelift.',
  'Mercedes-Benz GLK 350 2014': 'The 2014 GLK 350 has the 2013 facelift, with a new direct-injection 3.5L V6, a new cabin and new lights.',
  'Mercedes-Benz GLK 350 2015': 'The 2015 GLK 350 is the last year of the GLK before Mercedes replaced it with the GLC.'
};

const genFor = (g) => GENS.find((x) => x.m === `${g.make} ${g.model}` && g.year >= x.from && g.year <= x.to) || null;
const mid = (r) => (r ? (r[0] + r[1]) / 2 : 0);

// How this year's tokunbo (or used) price sits against the other years we track for the same model
function compare(g, all) {
  const key = g.tokunbo ? 'tokunbo' : 'used';
  const same = all.filter((x) => x.make === g.make && x.model === g.model && x.status === 'published' && x[key]).sort((a, b) => a.year - b.year);
  if (same.length < 2) return null;
  const me = mid(g[key]);
  const older = same.filter((x) => x.year < g.year).pop();
  const newer = same.find((x) => x.year > g.year);
  const label = key === 'tokunbo' ? 'tokunbo' : 'Nigerian-used';
  const lines = [];
  if (older) lines.push(`Against a ${older.year} (${naira(older[key][0])} to ${naira(older[key][1])}), you pay about ${naira(Math.round((me - mid(older[key])) / 50000) * 50000)} more for ${g.year - older.year} ${g.year - older.year === 1 ? 'year' : 'years'} younger.`);
  if (newer) lines.push(`Stepping up to a ${newer.year} (${naira(newer[key][0])} to ${naira(newer[key][1])}) adds about ${naira(Math.round((mid(newer[key]) - me) / 50000) * 50000)}.`);
  const rows = same.map((x) => `${x.year}: ${naira(x[key][0])} to ${naira(x[key][1])}${x.year === g.year ? ' (this guide)' : ''}`);
  return { h2: `${g.title} price against other years`, p: [`Here are the ${label} ranges we track for the ${g.make} ${g.model}. ${lines.join(' ')}`], li: rows };
}

// The extra sections for one guide. all = every published guide (for the year comparison).
function sections(g, all = [], now = new Date()) {
  const out = [];
  const gen = genFor(g);
  const model = MODELS[`${g.make} ${g.model}`];
  const yearText = YEARS[`${g.make} ${g.model} ${g.year}`];
  const age = now.getFullYear() - g.year;
  if (yearText || gen) {
    out.push({ h2: `What you get in a ${g.title}`, p: [yearText, gen ? `It belongs to the ${gen.name}, sold from ${gen.from} to ${gen.to}. Trims: ${gen.trims}.` : ''].filter(Boolean) });
  }
  const cmp = compare(g, all);
  if (cmp) out.push(cmp);
  out.push({ h2: `What moves a ${g.title} up or down the range`, li: [
    `Age and mileage: in ${now.getFullYear()} this car is about ${age} years old. Low, provable mileage puts it near the top of the range.`,
    gen ? `Trim: higher trims (${gen.trims.split(/, | and /).slice(-2).join(' and ')}) sell at the top; base trims at the bottom.` : 'Trim: higher trims with leather, sunroof and better screens sell at the top of the range.',
    'Tokunbo or Nigerian used: a tokunbo car has just arrived from abroad, while a Nigerian-used car has been driven here and costs less.',
    'Papers: customs papers, a clean VIN history and complete registration all add value. Missing papers lower the price and raise your risk.',
    'Condition: accident repairs, flood signs, worn tyres and a weak air conditioner all justify asking for less.'
  ] });
  if (gen) out.push({ h2: `What to check before you buy a ${g.title}`, li: gen.check });
  if (model) out.push({ h2: `Running a ${g.make} ${g.model} in Nigeria`, p: [model.running, model.resale] });
  out.push({ h2: `How to buy a ${g.title} safely`, li: [
    'Run a VIN check before you pay anything. The free check confirms the factory details (make, model, year, engine); accident, flood and mileage records need a paid history report.',
    'See the car in daylight, start it from cold and drive it on a mix of roads.',
    'Take a mechanic you trust, or ask for the inspection report on the car\'s page.',
    'Pay only into the seller\'s business account shown on the car page, never a personal account you were given on the phone.'
  ] });
  return out;
}

module.exports = { sections, MODELS, GENS, YEARS, genFor };
