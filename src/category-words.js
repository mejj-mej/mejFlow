// Words that point to a category, in English, Filipino and common shop names.
// Add a word here to teach mejFlow something for everyone. Personal habits are learned from history (memory.js).
// These are plain keyword rules, not AI.

const expenseWords = {
  'Groceries': 'grocery, groceries, supermarket, hypermarket, palengke, wet market, puregold, savemore, waltermart, landers, s&r, metromart, shopwise, alfamart, dali, osave, 7 eleven, 7eleven, 711, ministop, lawson, familymart, family mart, uncle johns, bigas, gulay, karne, itlog, egg, eggs, milk, gatas, bread, tinapay, fruits, prutas, sari sari',
  'Food & Dining': 'coffee, kape, cafe, latte, starbucks, milk tea, milktea, boba, breakfast, almusal, lunch, tanghalian, dinner, hapunan, brunch, merienda, meryenda, snack, snacks, food, pagkain, kain, ulam, carinderia, karinderya, turo turo, restaurant, resto, jollibee, jabee, mcdo, mcdonald, mcdonalds, kfc, chowking, mang inasal, greenwich, pizza, burger, shawarma, siomai, siomay, fishball, kwek kwek, isaw, street food, samgyup, samgyupsal, ramen, sushi, foodpanda, food panda, grabfood, grab food, dunkin, zus, pickup coffee, tim hortons, coffee bean, cbtl, gong cha, chatime, macao imperial, red ribbon, goldilocks, bakery, panaderya, pandesal, ice cream, donut, donuts, yellow cab, shakeys, bonchon, army navy, buffet, silog, tapsilog, lugaw, pares, halo halo, cake, takeout',
  'Transportation': 'grab, angkas, joyride, move it, indrive, taxi, jeep, jeepney, bus, uv express, uv, tricycle, trike, pedicab, mrt, lrt, train, beep card, beep, fare, pamasahe, gas, gasolina, petron, shell, caltex, seaoil, cleanfuel, diesel, fuel, parking, toll, autosweep, easytrip, rfid, nlex, slex, lto, car wash, commute, p2p, lalamove, transport, ferry',
  'Shopping': 'shopee, lazada, shein, temu, zalora, tiktok shop, amazon, uniqlo, h&m, bench, penshoppe, clothes, damit, shirt, pants, shoes, sapatos, bag, sm store, department store, mall, divisoria, ukay, ikea, mr diy, miniso, muji, daiso, national bookstore, ace hardware, handyman, datablitz, gadget, abenson, power mac, store, keyboard, headset, phone case',
  'Bills & Utilities': 'meralco, electric, electricity, kuryente, water bill, tubig, maynilad, manila water, internet, wifi, pldt, globe, smart, converge, dito, sky cable, load, prepaid, postpaid, bill, bills, bayad center, lpg, gasul, insurance, sss, philhealth, pag ibig, pagibig, service charge, bank fee, annual fee, transfer fee, instapay fee',
  'Rent & Housing': 'rent, upa, renta, condo, condo dues, association dues, dorm, boarding house, bedspace, apartment, landlord, mortgage, amortization, house repair, furniture',
  'Health': 'pharmacy, botika, mercury drug, mercury, medicine, meds, gamot, doctor, doktor, checkup, check up, hospital, ospital, clinic, dentist, dental, vitamins, gym, fitness, southstar, rose pharmacy, generika, laboratory, lab test, vaccine, eyeglasses',
  'Entertainment': 'movie, movies, sine, cinema, game, games, steam, valorant, roblox, mobile legends, riot games, league of legends, playstation, nintendo, concert, ktv, karaoke, inuman, beer, alak, vacation, hotel, airbnb, resort, cebu pacific, agoda, klook, booking com, bowling, arcade, timezone, outing, gala, museum',
  'Education': 'tuition, matrikula, school, school supplies, book, books, libro, course, udemy, coursera, class, workshop, print, printing, photocopy, xerox, exam, thesis',
  'Subscriptions': 'netflix, spotify, youtube premium, disney, hbo, icloud, google one, google storage, chatgpt, openai, claude, anthropic, canva, figma, adobe, github, notion, subscription, membership, prime video, viu, crunchyroll, discord nitro, apple com bill, microsoft 365, framer, cursor',
  'Personal Care': 'haircut, gupit, barber, barbershop, salon, parlor, spa, massage, nails, manicure, pedicure, skincare, facial, derma, shampoo, soap, sabon, toiletries, makeup, cosmetics, perfume, watsons, laundry, labada',
};
const incomeWords = {
  'Salary': 'salary, sweldo, sahod, payroll, payday, 13th month, bonus, wage, wages',
  'Freelance': 'freelance, client, raket, sideline, gig, upwork, fiverr, project payment',
  'Business Income': 'benta, sales, sold, business, customer',
  'Allowance': 'allowance, baon',
  'Commission': 'commission, komisyon',
  'Interest': 'interest, dividend, dividends',
  'Gifts': 'gift, regalo, aguinaldo, pamasko, ampao, ang pao',
  'Other Income': 'refund, cashback, rebate, reimbursement, reimbursed, reversal',
};

/** Lowercase words separated by single spaces, so "STARBUCKS-BGC #12" and "starbucks bgc 12" compare equal. */
export function normalize(text) {
  return String(text ?? '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f'’]/g, '')
    .replace(/[^a-z0-9&]+/g, ' ').trim();
}

function toRules(groups) {
  return Object.entries(groups)
    .flatMap(([category, words]) => words.split(',').map(word => ({ category, word: word.trim() })))
    // Longest first, so "grab food" (dining) wins over "grab" (transport).
    .sort((a, b) => b.word.length - a.word.length);
}
const rules = { expense: toRules(expenseWords), income: toRules(incomeWords) };

/** Returns { category, word } for the most specific word found, or null. */
export function categoryFromWords(text, kind = 'expense') {
  const padded = ` ${normalize(text)} `;
  const hit = rules[kind].find(({ word }) => padded.includes(` ${word} `));
  return hit ? { ...hit } : null;
}
