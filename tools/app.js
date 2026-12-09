'use strict';

const buttons = [...document.querySelectorAll('[data-filter]')];
const cards = [...document.querySelectorAll('.tool')];
const search = document.getElementById('search');
const reviews = [...document.querySelectorAll('[data-review-result]')];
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

  let matchingReviews = 0;
  for (const review of reviews) {
    const match = category === 'all' && words.length > 0
      && words.every(word => review.dataset.keywords.includes(word));
    review.hidden = !match;
    if (match) matchingReviews++;
  }
  const count = visible + (visible === 1 ? ' tool' : ' tools');
  document.getElementById('count').textContent = matchingReviews
    ? count + ' · ' + matchingReviews + (matchingReviews === 1 ? ' matching review' : ' matching reviews')
    : count + ' available';
  document.getElementById('empty').hidden = visible + matchingReviews > 0;
  buttons.forEach(button => button.setAttribute('aria-pressed', String(button.dataset.filter === category)));
}

buttons.forEach(button => button.onclick = () => {
  category = button.dataset.filter;
  filter();
});
search.oninput = filter;
filter();
