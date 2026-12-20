// Drag-and-drop reordering for a row of pills, by a grip on each one.
//
// Built on pointer events rather than the HTML5 drag API, which iOS Safari only
// half supports and which never fires from a finger on most Android browsers.
// Only the grip starts a drag, so tapping a pill's name still opens it and a
// finger on the rest of the row still scrolls the page.

/**
 * Make the `itemSelector` children of `container` reorderable. Each item needs
 * a `data-id` and a `.drag-grip` inside it. `onReorder(ids)` gets the new order
 * when a drag ends somewhere other than where it started.
 */
export function sortable(container, itemSelector, onReorder) {
  container.addEventListener('pointerdown', (e) => {
    const grip = e.target.closest('.drag-grip');
    const item = grip?.closest(itemSelector);
    if (!item || !container.contains(item) || e.button > 0) return;
    e.preventDefault();

    const before = ids();
    item.classList.add('dragging');
    container.classList.add('sorting');

    const move = (ev) => {
      // Tracked on the window, so find what is under the finger by position
      // rather than by event target.
      const under = document.elementFromPoint(ev.clientX, ev.clientY)?.closest(itemSelector);
      if (!under || under === item || !container.contains(under)) return;
      const r = under.getBoundingClientRect();
      // The finger is over this pill, so only its left or right half matters.
      const goesBefore = ev.clientX < r.left + r.width / 2;
      under.parentNode.insertBefore(item, goesBefore ? under : under.nextSibling);
    };

    const end = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', end);
      window.removeEventListener('pointercancel', end);
      item.classList.remove('dragging');
      container.classList.remove('sorting');
      const after = ids();
      if (after.join('|') !== before.join('|')) onReorder(after);
    };

    // On the window, not the grip: the finger leaves the grip at once, and
    // pointer capture is not honoured everywhere.
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', end);
    window.addEventListener('pointercancel', end);
  });

  function ids() {
    return [...container.querySelectorAll(itemSelector)].map((n) => n.dataset.id);
  }
}

/** The grip a pill is dragged by. */
export function dragGrip(el, label) {
  return el('span', {
    class: 'drag-grip',
    title: `Drag to reorder ${label}`,
    'aria-hidden': 'true',
    text: '⠿',
  });
}
