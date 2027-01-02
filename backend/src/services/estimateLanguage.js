// Keep product identifiers literal. Only translate the framing of a
// recognised measurement, without discarding unknown words or negations.
const measures = {
  metre:['మీటర్లు','मीटर','metres','metres'],
  kg:['కిలోలు','किलो','kg','kg'],
  litre:['లీటర్లు','लीटर','litres','litres'],
  day:['రోజులు','दिन','days','days'],
  hour:['గంటలు','घंटे','hours','hours'],
  night:['రాత్రులు','रातें','nights','nights'],
  piece:['ముక్కలు','पीस','pieces','pieces'],
  session:['సెషన్లు','सत्र','sessions','sessions'],
}
const languages=['te','hi','te-Latn','hi-Latn']
function unitFor(value) {
  return Object.keys(measures).find(k=>k===value || measures[k].includes(value))
}
export function spendingQuestion(input) {
  const text=input.trim().toLowerCase().replace(/[?।!]+$/u,'').trim()
  const request=/^(₹[\d,.]+)\s+(లో|में|lo|mein) (.{1,96}?) (ఎన్ని|कितने|enni|kitne) (\S+) (వస్తాయి|मिलेंगे|vastayi|milenge)$/u.exec(text)
  if (request) {
    const unit=unitFor(request[5])
    const language=languages[['ఎన్ని','कितने','enni','kitne'].indexOf(request[4])]
    if (unit) return {language,question:'How many '+unit+' of '+request[3]+' can I get for '+request[1]+'?'}
  }
  const quote=/^(\d{1,6}(?:\.\d{1,3})?) (\S+) (.{1,96}?) (?:కి |కు |का |की |ki |ka )?(?:ధర |कीमत |दाम |rate )?(ఎంత|कितना|कितने|entha|kitna|kitne)(?: hai| है)?$/u.exec(text)
  if (!quote) return null
  const unit=unitFor(quote[2])
  if (!unit) return null
  const language=quote[4]==='ఎంత'?'te':quote[4]==='entha'?'te-Latn':quote[4].startsWith('k')?'hi-Latn':'hi'
  return { language,question:'How much for '+quote[1]+' '+unit+' of '+quote[3].replace(/^of /,'')+'?' }
}

// Translate labels on the server's own calculation. Monetary amounts,
// quantities and all independently saved qualifications remain verbatim.
export function localizedEstimate(answer,language) {
  const i=languages.indexOf(language)
  if (i<0) return answer
  const labels=[
    ['ప్రాథమిక అంచనా','కనీస ఆర్డర్','కనీస ఆర్డర్ కంటే తక్కువ','అదనపు రుసుములకు ముందు ఈ బడ్జెట్‌లో వచ్చే పూర్తి యూనిట్లు'],
    ['मूल अनुमान','न्यूनतम ऑर्डर','यह न्यूनतम ऑर्डर से कम है','अतिरिक्त शुल्क से पहले इस बजट में पूरी इकाइयाँ'],
    ['Prathamika anchana','Kanisa order','Kanisa order kante takkuva','Adanapu charges mundu ee budget lo poorthi units'],
    ['Anumaanit keemat','Minimum order','Yeh minimum order se kam hai','Extra charges se pehle is budget mein poori units'],
  ][i]
  const measure=(n,u)=>n+' '+(measures[unitFor(u)]?.[i]||u)
  return answer.split('\n').map(line=>line
    .replace(/ — (₹[\d,.]+) per ([a-z]+)\. Whole units within budget, before any extra charges:$/,(_,price,u)=>
      ' — '+price+' / '+measure('1',u)+'. '+labels[3]+':')
    .replace(/(\d+(?:\.\d+)?) ([a-z]+) × (₹[\d,.]+) per ([a-z]+) = (₹[\d,.]+) \(base estimate\)\.$/,
      (_,n,u,p,per,total)=>measure(n,u)+' × '+p+' / '+measure('1',per)+' = '+total+' ('+labels[0]+').')
    .replace(/^(Minimum order: |This is below the minimum order of )([\d.]+) ([a-z]+)\.$/,
      (_,prefix,n,u)=>labels[prefix.startsWith('This')?2:1]+' · '+measure(n,u)+'.')
  ).join('\n')
}
