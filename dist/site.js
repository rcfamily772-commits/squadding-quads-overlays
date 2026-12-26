'use strict';
const menu = document.querySelector('.menu');
const nav = document.querySelector('nav');
const navigation = [...nav.querySelectorAll('a')];
const sections = navigation.map(link => document.querySelector(link.hash));
function setMenu(open) {
  nav.classList.toggle('open', open);
  menu.setAttribute('aria-expanded', String(open));
  menu.setAttribute('aria-label', open ? 'Close navigation' : 'Open navigation');
}
menu.addEventListener('click', () => setMenu(!nav.classList.contains('open')));
document.addEventListener('click', event => {
  if (!menu.contains(event.target)) setMenu(false);
});
document.addEventListener('focusin', event => {
  if (!event.target.closest('header')) setMenu(false);
});
document.addEventListener('keydown', event => {
  if (event.key === 'Escape' && nav.classList.contains('open')) {
    setMenu(false);
    menu.focus();
  }
});
const header = document.querySelector('.top');
let lastSection = -1;
function activeSection() {
  const mark = header.offsetHeight + 40;
  const bottom = Math.ceil(window.innerHeight + window.scrollY) >= document.documentElement.scrollHeight - 2;
  let index = 0;
  sections.forEach((section, i) => {
    if (section.getBoundingClientRect().top <= mark || bottom) index = i;
  });
  if (lastSection === index) return;
  navigation.forEach((item, i) => {
    if (index === i) item.setAttribute('aria-current', 'location');
    else item.removeAttribute('aria-current');
  });
  lastSection = index;
}
window.addEventListener('scroll', activeSection, {passive:true});
window.addEventListener('resize', () => {
  if (window.innerWidth > 940) setMenu(false);
  activeSection();
});
activeSection();
const photoArea = document.querySelector('.photos');
const photos = [...photoArea.querySelectorAll('img')];
const dots = [...document.querySelectorAll('.dots button')];
const caption = document.querySelector('.gear-name');
let current = 0;
function show(index) {
  current = (index + photos.length) % photos.length;
  photos.forEach((photo, i) => {
    photo.classList.toggle('active', i === current);
    photo.setAttribute('aria-hidden', String(i !== current));
    dots[i].setAttribute('aria-pressed', String(i === current));
  });
  caption.textContent = dots[current].dataset.name;
}
dots.forEach((button,i) => button.addEventListener('click', () => show(i)));
let touch;
photoArea.addEventListener('touchstart', event => {
  touch = event.touches.length === 1 ? event.touches[0] : null;
}, {passive:true});
photoArea.addEventListener('touchend',event => {
  if (!touch) return;
  const dx = event.changedTouches[0].clientX - touch.clientX;
  const dy = event.changedTouches[0].clientY - touch.clientY;
  if (Math.abs(dx) > Math.max(Math.abs(dy), 44)) show(current + (dx < 0 ? 1 : -1));
  touch = null;
}, {passive:true});
const filters = [...document.querySelectorAll('[data-filter]')];
const tools = [...document.querySelectorAll('[data-type]')];
filters.forEach(filter => filter.addEventListener('click', () => {
  const type = filter.dataset.filter;
  filters.forEach(item => item.setAttribute('aria-pressed', String(item === filter)));
  tools.forEach(tool => {tool.hidden = type !== 'all' && !tool.dataset.type.split(' ').includes(type)});
  activeSection();
}));
