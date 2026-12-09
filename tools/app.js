'use strict';

const buttons = [...document.querySelectorAll('[data-filter]')];
const cards = [...document.querySelectorAll('.tool')];
const search = document.getElementById('search');
const review = document.getElementById('review-result');
let category = 'all';

function filter() {
  const words = search.value.trim().toLowerCase().split(/\s+/).filter(Boolean);
  let visible = 0;
  for (const card of cards) {
    const inCategory = category === 'all' || card.dataset.category.split(' ').includes(category);
    const match = inCategory && words.every(word => card.dataset.search.includes(word));
    card.hidden = !match;
    if (match) visible++;
  }

  const showReview = review && category === 'all' && words.length > 0
    && words.every(word => review.dataset.keywords.includes(word));
  if (review) review.hidden = !showReview;
  const count = visible + (visible === 1 ? ' tool' : ' tools');
  document.getElementById('count').textContent = showReview ? count + ' · 1 matching review' : count + ' available';
  document.getElementById('empty').hidden = visible !== 0 || Boolean(showReview);
  buttons.forEach(button => button.setAttribute('aria-pressed', String(button.dataset.filter === category)));
}

buttons.forEach(button => button.onclick = () => {
  category = button.dataset.filter;
  filter();
});
search.oninput = filter;
filter();
