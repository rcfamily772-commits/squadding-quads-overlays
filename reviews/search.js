const input = document.querySelector('#review-search');
const cards = [...document.querySelectorAll('.review-card')];
const status = document.querySelector('#matches');
function filterReviews() {
  const words = input.value.trim().toLowerCase().split(/\s+/).filter(Boolean);
  let count = 0;
  for (const card of cards) {
    const text = (card.textContent + ' ' + card.dataset.keywords).toLowerCase();
    card.hidden = !words.every(word => text.includes(word));
    if (!card.hidden) count++;
  }
  status.textContent = count === 0 ? 'No matching reviews. Try “Goggles 3” or “analogue”.'
    : count + (count === 1 ? ' review' : ' reviews');
}
input.addEventListener('input', filterReviews);
document.querySelector('#search-controls').hidden = false;
filterReviews();
