// The sticky location bar at the top of the page. Every section reads from it.

import { el, clear, mount, accuracyLabel } from './util.js';
import { sortable, dragGrip } from './sortable.js';
import {
  getLocation,
  onLocation,
  searchLocation,
  useDeviceLocation,
  clearLocation,
  setLocation,
  savePlace,
  removePlace,
  reorderPlaces,
  setDefaultPlace,
  onSavedPlaces,
  onFollowChange,
  startFollowing,
  stopFollowing,
  isFollowing,
  isDeviceFix,
  isSaved,
  wantsFollow,
  relabelCoordinatePlaces,
  placeId,
  COARSE_FIX_M,
} from './store.js';

export function locationBar() {
  const input = el('input', {
    type: 'search',
    class: 'loc-input',
    placeholder: 'ZIP code, city, town or county',
    'aria-label': 'Location by ZIP code, city, town or county',
    autocomplete: 'off',
    enterkeyhint: 'search',
  });
  const submit = el('button', { class: 'btn primary', type: 'submit', text: 'Search' });
  const gps = el(
    'button',
    { class: 'btn', type: 'button', title: 'Use this device’s location' },
    el('span', { class: 'gps-dot', 'aria-hidden': 'true' }),
    'Use my location',
  );
  const follow = el(
    'button',
    {
      class: 'btn',
      type: 'button',
      'aria-pressed': 'false',
      title: 'Keep the forecast on the move with you',
    },
    el('span', { class: 'follow-dot', 'aria-hidden': 'true' }),
    el('span', { class: 'btn-label', text: 'Follow me' }),
  );
  const current = el('div', { class: 'loc-current' });
  const message = el('div', { class: 'loc-message', role: 'status' });

  /** One place for every message the bar shows, error or not. */
  function say(text, { error = false, help = [] } = {}) {
    message.className = `loc-message${error ? ' error' : ''}`;
    clear(message);
    if (!text) return;
    message.append(el('p', { text }));
    if (help.length) {
      message.append(el('ul', { class: 'loc-help' }, help.map((step) => el('li', { text: step }))));
    }
  }

  const form = el('form', { class: 'loc-form' }, input, submit, gps, follow);

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const q = input.value.trim();
    if (!q) return;
    setBusy(submit, true, 'Searching…');
    say('');
    try {
      await searchLocation(q);
      input.value = '';
      input.blur();
    } catch (err) {
      say(err.message, { error: true });
    } finally {
      setBusy(submit, false, 'Search');
    }
  });

  const restoreGps = () => {
    gps.disabled = false;
    clear(gps).append(el('span', { class: 'gps-dot', 'aria-hidden': 'true' }), 'Use my location');
  };

  gps.addEventListener('click', async () => {
    setBusy(gps, true, 'Locating…');
    say('Asking your device where it is…');
    try {
      // The first fix is usually the coarse one; saying so explains the wait.
      const place = await useDeviceLocation({
        onProgress(m) {
          if (m > COARSE_FIX_M) say(`Got a rough fix (${accuracyLabel(m)}) — holding on for GPS…`);
        },
      });
      if (place.accuracyM > COARSE_FIX_M) {
        say(
          `That fix is only good to ${accuracyLabel(place.accuracyM)}, which means the device answered from the network rather than GPS.`,
          { help: PRECISE_HELP },
        );
      } else {
        say('');
      }
    } catch (err) {
      say(err.message, { error: true, help: err.help || [] });
    } finally {
      restoreGps();
    }
  });

  function beginFollowing() {
    say('Following this device — the forecast will move with you.');
    startFollowing({
      onFix(place) {
        say(`Following — now showing ${place.label}.`);
      },
      onError(err) {
        say(err.message, { error: !err.transient, help: err.help || [] });
      },
    });
  }

  follow.addEventListener('click', () => {
    if (isFollowing()) {
      stopFollowing();
      say('');
      return;
    }
    beginFollowing();
  });

  // Follow mode stays on across reloads and reboots until it is switched off.
  if (wantsFollow()) beginFollowing();

  onFollowChange((on) => {
    follow.classList.toggle('on', on);
    follow.setAttribute('aria-pressed', String(on));
    follow.querySelector('.btn-label').textContent = on ? 'Following' : 'Follow me';
  });

  // The lamp on this button is a claim about what the page is showing, not a
  // record of a button once pressed: it burns while the place on screen is where
  // this device last reported itself to be. Searching, or tapping a saved pill,
  // is the user saying "show me somewhere else", and the lamp goes out with it;
  // coming back — including on the next visit — lights it again.
  onLocation((place) => {
    const here = isDeviceFix(place);
    gps.classList.toggle('on', here);
    gps.title = here
      ? 'Showing this device\u2019s location \u2014 tap for a fresh fix'
      : 'Use this device\u2019s location';
  });

  onLocation((place) => {
    clear(current);
    if (!place) {
      current.append(el('span', { class: 'loc-empty', text: 'No location set yet — search above or tap “Use my location”.' }));
      return;
    }
    current.append(
      el('span', { class: 'loc-pin', html: PIN }),
      el(
        'div',
        { class: 'loc-text' },
        el('b', { text: place.label }),
        el('span', {
          class: `loc-coords${place.accuracyM > COARSE_FIX_M ? ' coarse' : ''}`,
          text:
            `${place.lat.toFixed(4)}, ${place.lon.toFixed(4)}` +
            (place.source ? ` · ${place.source}` : '') +
            (place.accuracyM ? ` · ${accuracyLabel(place.accuracyM)}` : ''),
        }),
      ),
      saveButton(place),
      el('button', {
        class: 'loc-clear',
        type: 'button',
        title: 'Forget this location',
        'aria-label': 'Forget this location',
        text: '✕',
        onClick() {
          clearLocation();
          input.focus();
        },
      }),
    );
  });

  // Saved places. Tap the name to switch to one, the star to make it the place
  // this page opens on, the ✕ to forget it, and drag the grip to reorder.
  const places = el('div', { class: 'place-pills' });
  sortable(places, '.place-pill', reorderPlaces);

  onSavedPlaces((list) => {
    clear(places);
    if (!list.length) return;
    const active = getLocation();
    mount(places,
      el('span', { class: 'fine-print', text: 'Saved:' }),
      list.map((p) =>
        el(
          'div',
          { class: `place-pill${active && p.id === placeId(active) ? ' active' : ''}`, 'data-id': p.id },
          dragGrip(el, p.label),
          el('button', {
            class: `place-star${p.isDefault ? ' is-default' : ''}`,
            type: 'button',
            title: p.isDefault ? 'Opens here by default' : 'Make this the default location',
            'aria-label': p.isDefault ? `${p.label} is the default location` : `Make ${p.label} the default location`,
            'aria-pressed': String(Boolean(p.isDefault)),
            text: p.isDefault ? '★' : '☆',
            onClick() {
              setDefaultPlace(p.id);
            },
          }),
          el('button', {
            class: 'place-pick',
            type: 'button',
            text: p.label,
            title: `Show weather for ${p.label}`,
            onClick() {
              setLocation({ lat: p.lat, lon: p.lon, label: p.label, source: p.source || 'saved place' });
            },
          }),
          el('button', {
            class: 'place-del',
            type: 'button',
            title: `Forget ${p.label}`,
            'aria-label': `Forget ${p.label}`,
            text: '✕',
            onClick() {
              removePlace(p.id);
            },
          }),
        ),
      ),
    );
  });

  // Places become pills only when saved with the button — searching somewhere
  // once no longer adds it to the list.
  function saveButton(place) {
    const on = isSaved(place);
    return el('button', {
      class: `btn loc-save${on ? ' on' : ''}`,
      type: 'button',
      'aria-pressed': String(on),
      title: on ? `Remove ${place.label} from saved places` : `Save ${place.label}`,
      text: on ? '★ Saved' : '☆ Save',
      onClick() {
        if (isSaved(place)) removePlace(placeId(place));
        else savePlace(place);
      },
    });
  }

  // The button's state follows the list, wherever the list changes.
  onSavedPlaces(() => {
    const place = getLocation();
    const btn = current.querySelector('.loc-save');
    if (place && btn) btn.replaceWith(saveButton(place));
  });

  void relabelCoordinatePlaces();

  const alternatives = el('div', { class: 'loc-alts' });
  onLocation((place) => {
    clear(alternatives);
    if (!place?.alternatives?.length) return;
    mount(alternatives,
      el('span', { class: 'fine-print', text: 'Did you mean:' }),
      place.alternatives.slice(0, 4).map((alt) =>
        el('button', {
          class: 'chip',
          type: 'button',
          text: alt.label,
          onClick() {
            searchLocation(alt.label).catch(() => {});
          },
        }),
      ),
    );
  });

  return el(
    'div',
    { class: 'loc-bar' },
    form,
    places,
    current,
    alternatives,
    message,
    el(
      'p',
      { class: 'privacy-note' },
      el('span', { class: 'lock', html: LOCK }),
      el('span', {
        html:
          '<b>All of your data is 100% private.</b> Your location is stored only in this browser and is never sold, shared, ' +
          'or tied to an identity. There are no accounts, no cookies, no trackers, and no analytics. ' +
          'Forecast providers only ever see a bare coordinate, with nothing attached to it.',
      }),
    ),
  );
}

// A fix this vague came from the network, not the satellites — on both phones
// the cure is the same permission, worded differently.
const PRECISE_HELP = [
  'iPhone: Settings → Privacy & Security → Location Services → Safari Websites, and turn on Precise Location.',
  'Android: long-press the browser icon → App info → Permissions → Location, and turn on “Use precise location”.',
  'Then tap “Use my location” again — outdoors, or by a window, gets the satellites in play.',
];

function setBusy(btn, busy, label) {
  btn.disabled = busy;
  btn.textContent = busy ? label : label;
}

const PIN = `<svg viewBox="0 0 24 24" width="18" height="18" fill="none"><path d="M12 22s7-6.1 7-11a7 7 0 1 0-14 0c0 4.9 7 11 7 11Z" stroke="currentColor" stroke-width="1.8"/><circle cx="12" cy="11" r="2.6" fill="currentColor"/></svg>`;
const LOCK = `<svg viewBox="0 0 24 24" width="15" height="15" fill="none"><rect x="4.5" y="10.5" width="15" height="10" rx="2.5" stroke="currentColor" stroke-width="1.7"/><path d="M8 10.5V8a4 4 0 1 1 8 0v2.5" stroke="currentColor" stroke-width="1.7"/></svg>`;

export { getLocation };
