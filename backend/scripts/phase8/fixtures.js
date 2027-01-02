// Fictional data only. The last two businesses are held out of the debugging run.
export const businesses = [
  ['Textiles','Cedar Weaves','metre','Design consultation',
    'Can I order swatches?', 'Swatches ship in packs of six.', 'How many fabric samples are in a pack?', 'six',
    'Dye matching requires a physical sample.', 'What is required for dye matching?', 'physical sample',
    'Cotton,145,shirts;Linen,320,curtains;Denim,260,jackets;Silk,750,scarves;Nylon,155,raincoats;Jersey,175,sportswear',
    'Thread kit,Zip kit,Button kit', 'linen crease warranty'],
  ['Restaurant','Lake Kitchen','kg','Tasting session',
    'Do you cater events?', 'Event catering starts at 25 guests.', 'How many guests do I need for event catering?', '25',
    'Takeaway pickup is at the side counter.', 'Where is takeaway pickup?', 'side counter',
    'Paneer curry,440,buffets;Lemon rice,185,lunch boxes;Dal fry,220,family meals;Veg biryani,295,parties;Tomato soup,140,starters;Fruit salad,340,desserts',
    'Masala tea,Filter coffee,Fresh lime', 'midnight drone delivery'],
  ['School','Orbit Academy','hour','Trial lesson',
    'Do you provide certificates?', 'Certificates require 80 percent attendance.', 'How much attendance do I need for a certificate?', '80',
    'The lending library closes at 6 pm.', 'When does the lending library close?', '6 pm',
    'Guitar,510,accompaniment;Piano,670,recitals;Algebra,350,equations;Drawing,440,sketching;French,580,conversation;Robotics,780,automation',
    'Practice book,Drawing pad,Revision guide', 'university admission guarantee'],
  ['Electronics','Signal Works','piece','Device inspection',
    'How long is the repair warranty?', 'Repair warranty lasts 90 days.', 'How many days are repairs covered for?', '90',
    'Original receipts are required for exchanges.', 'What is required for exchanges?', 'original receipts',
    'Power bank,950,travel charging;USB hub,520,extra ports;Desk lamp,670,reading;Webcam,1190,video meetings;Mouse pad,210,gaming;Tripod,810,photography',
    'HDMI cable,Audio cable,Power cable', 'free lifetime replacement'],
  ['Travel','Bay Trails','day','Itinerary review',
    'Is a deposit required?', 'A reservation deposit of 20 percent is required.', 'What percentage do I pay as a deposit?', '20',
    'Tour groups meet at the clock tower.', 'Where do tour groups meet?', 'clock tower',
    'City walk,810,heritage;River cruise,1500,sightseeing;Hill trek,1250,hiking;Kayak rental,740,paddling;Birdwatching,920,wildlife;Food trail,1120,tasting',
    'Route map,Travel pouch,Rain cover','helicopter transfers'],
  ['Salon','Fern Studio','piece','Style consultation',
    'What is your cancellation policy?', 'Please cancel at least 12 hours ahead.', 'How many hours ahead should I cancel?', '12',
    'Keratin aftercare instructions are available at reception.', 'Where are keratin aftercare instructions available?', 'reception',
    'Hair serum,420,frizz control;Beard oil,360,grooming;Hair mask,570,conditioning;Round brush,180,styling;Dry shampoo,490,oil absorption;Scalp brush,270,massage',
    'Hair clip,Pocket comb,Silk band','permanent colour guarantee'],
  ['Real estate','Meadow Spaces','day','Site visit',
    'Do you charge a viewing fee?', 'The viewing fee is waived on weekdays.', 'When can I view a property without a fee?', 'weekdays',
    'Visitor passes are issued at the east gate.', 'Where are visitor passes issued?', 'east gate',
    'Meeting room,1250,interviews;Open desk,490,coworking;Event hall,4500,conferences;Photo studio,2150,photoshoots;Training room,3200,workshops;Private cabin,1720,quiet work',
    'Desk mat,Access sleeve,Locker tag','guaranteed rental yield'],
  ['Bakery','Dawn Bakes','kg','Cake tasting',
    'Can you print custom cake toppers?', 'Custom toppers need 48 hours of notice.', 'How far ahead should I request a custom topper in hours?', '48',
    'Wedding samples are collected at the garden kiosk.', 'Where are wedding samples collected?', 'garden kiosk',
    'Carrot cake,850,birthdays;Oat cookies,435,tea breaks;Brownies,620,gifting;Sourdough,395,sandwiches;Butter biscuits,505,snacks;Vanilla sponge,730,layer cakes',
    'Icing bag,Cake board,Pastry box','edible gold printing'],
].map(([sector, name, unit, service, faq, answer, paraphrase, fact, note, question, detail, menu, products, unsupported], index) => ({
  sector, name, unit, service, faq, answer, paraphrase, fact, note, question, detail, unsupported,
  heldOut: index >= 6, index, code: 'SRZONE' + (701 + index),
  rows: menu.split(';').map((s, j) => {
    const [item, price, use] = s.split(',')
    return { item, price: +price, use, min: (index + j) % 3 + 1, days: (index + j * 2) % 9 + 1 }
  }),
  products: products.split(',').map((item, j) => ({ item, price: 55 + 70 * j + 5 * index })),
}))

export function pdf(shop) {
  const lines = ['Published rates', 'Item | Common uses | INR/' + shop.unit + ' | Min. (' + shop.unit + ') | Days',
    ...shop.rows.map(r => [r.item, r.use, r.price, r.min, r.days].join(' | '))]
  const content = 'BT /F1 10 Tf 42 730 Td 17 TL\n' +
    lines.map(line => '(' + line.replace(/[()\\]/g, '\\$&') + ') Tj T*').join('\n') + '\nET'
  const objects = ['<< /Type /Catalog /Pages 2 0 R >>','<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    '<< /Length ' + content.length + ' >>\nstream\n' + content + '\nendstream']
  let bytes = '%PDF-1.4\n'
  const offsets = objects.map((obj, i) => {
    const offset = bytes.length
    bytes += (i + 1) + ' 0 obj\n' + obj + '\nendobj\n'
    return String(offset).padStart(10, '0') + ' 00000 n \n'
  })
  return Buffer.from(bytes + 'xref\n0 6\n0000000000 65535 f \n' + offsets.join('') +
    'trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n' + bytes.length + '\n%%EOF', 'ascii')
}
