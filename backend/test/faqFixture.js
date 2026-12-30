// Fixtures that publish FAQ 0 need an explicit answer on a new account.
export function saveTestFaq(owner, csrf) {
  return owner.put('/api/shop').set('X-CSRF-Token', csrf).send({
    shopName: 'Fictional business',
    faqs: [{ question: 'What are your opening hours?', answer: 'Open Monday to Saturday, 10 am to 7 pm.' }],
  }).expect(200)
}
