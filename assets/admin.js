/* ==========================================================================
   Eva's Touch — Dashboard
   API : /api/admin/* (Bearer token) + /api/product
   ========================================================================== */

(function () {
  'use strict';

  const params = new URLSearchParams(window.location.search);
  const LOCAL_HOSTS = ['localhost', '127.0.0.1', '0.0.0.0'];
  const API_BASE =
    params.get('api') ||
    window.EVA_ADMIN_API ||
    (LOCAL_HOSTS.includes(window.location.hostname)
      ? 'http://localhost:3000'
      : 'https://eva-touch-cod-backend.onrender.com');
  const API = API_BASE.replace(/\/$/, '') + '/api';
  const TOKEN_KEY = 'eva_admin_token';
  const STATUSES = [
    'nouvelle',
    'en préparation',
    'expédiée',
    'livrée',
    'retournée',
    'annulée',
  ];
  const TERMINAL_STATUSES = ['retournée', 'annulée'];
  const PERIODS = {
    today: "Aujourd'hui",
    yesterday: 'Hier',
    dayBefore: 'Avant-hier',
    week: 'Cette semaine',
    lastWeek: 'Semaine dernière',
    month: 'Ce mois-ci',
    all: 'Tout / Depuis le début',
    custom: 'Période personnalisée',
  };

  const $ = (selector, scope) => (scope || document).querySelector(selector);
  const $$ = (selector, scope) =>
    Array.from((scope || document).querySelectorAll(selector));

  const admin = {
    token: localStorage.getItem(TOKEN_KEY) || '',
    data: null,
    section: 'dashboard',
    period: 'week',
    chartMode: 'week',
    customFrom: '',
    customTo: '',
    orderStatus: 'all',
    orderSearch: '',
    messageFilter: 'all',
    loading: false,
  };

  let yalidineAutoSyncDone = false;
  let yalidineSyncing = false;

  /* ------------------------------------------------------------------ */
  /* Utilitaires                                                         */
  /* ------------------------------------------------------------------ */

  function esc(value) {
    return String(value == null ? '' : value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function money(value, currency) {
    const number = Number(value) || 0;
    return (
      number.toLocaleString('fr-FR', { maximumFractionDigits: 0 }) +
      ' ' +
      (currency || (admin.data && admin.data.settings.currency) || 'DZD')
    );
  }

  function localDayKey(date) {
    const value = date instanceof Date ? date : new Date(date);
    if (Number.isNaN(value.getTime())) return '';
    return [
      value.getFullYear(),
      String(value.getMonth() + 1).padStart(2, '0'),
      String(value.getDate()).padStart(2, '0'),
    ].join('-');
  }

  function shortDate(iso) {
    if (!iso) return '—';
    const date = new Date(iso);
    if (Number.isNaN(date.getTime())) return '—';
    return date.toLocaleDateString('fr-FR', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    });
  }

  function dateTime(iso) {
    if (!iso) return '—';
    const date = new Date(iso);
    if (Number.isNaN(date.getTime())) return '—';
    return (
      date.toLocaleDateString('fr-FR', { day: '2-digit', month: 'short' }) +
      ' · ' +
      date.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })
    );
  }

  // Les dates de commande sont enregistrées par le backend en heure
  // d'Algérie (Africa/Algiers, UTC+1 toute l'année). On garde ce fuseau
  // pour l'édition afin de ne pas décaler la date affichée / enregistrée.
  const ORDER_TIME_ZONE = 'Africa/Algiers';

  function datetimeLocalValue(iso) {
    if (!iso) return '';
    const date = new Date(iso);
    if (Number.isNaN(date.getTime())) return '';
    const parts = new Intl.DateTimeFormat('en-GB', {
      timeZone: ORDER_TIME_ZONE,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    }).formatToParts(date);
    const pick = (type) => {
      const part = parts.find((entry) => entry.type === type);
      return part ? part.value : '';
    };
    return `${pick('year')}-${pick('month')}-${pick('day')}T${pick(
      'hour'
    )}:${pick('minute')}`;
  }

  function datetimeLocalToIso(value) {
    const text = String(value || '').trim();
    if (!text) return null;
    const normalized = text.length === 16 ? `${text}:00` : text;
    const date = new Date(`${normalized}+01:00`);
    return Number.isNaN(date.getTime()) ? null : date.toISOString();
  }

  function timeAgo(iso) {
    if (!iso) return '';
    const diff = Date.now() - new Date(iso).getTime();
    if (!Number.isFinite(diff)) return '';
    const minutes = Math.round(diff / 60000);
    if (minutes < 1) return "à l'instant";
    if (minutes < 60) return `il y a ${minutes} min`;
    const hours = Math.round(minutes / 60);
    if (hours < 24) return `il y a ${hours} h`;
    const days = Math.round(hours / 24);
    if (days < 31) return `il y a ${days} j`;
    return shortDate(iso);
  }

  function norm(value) {
    return String(value || '')
      .replace(/[\s\uFE0F]/g, '')
      .toLowerCase();
  }

  function digits(value) {
    return String(value || '').replace(/\D/g, '');
  }

  function initials(name) {
    return String(name || '?')
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((part) => part[0] || '')
      .join('')
      .toUpperCase();
  }

  function statusSlug(status) {
    return String(status || '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]+/gi, '-')
      .replace(/^-+|-+$/g, '')
      .toLowerCase();
  }

  function isTerminalStatus(status) {
    return TERMINAL_STATUSES.includes(status);
  }

  function statusBadge(status) {
    const value = STATUSES.includes(status) ? status : 'nouvelle';
    return `<span class="status-badge ${statusSlug(value)}">${esc(value)}</span>`;
  }

  function shortOrderNumber(order) {
    const id = String((order && order.id) || '');
    const part = id.includes('-') ? id.slice(id.lastIndexOf('-') + 1) : id;
    const trimmed = part.replace(/^0+(?=\d)/, '');
    return trimmed || part;
  }

  function statusSelect(order) {
    const value = STATUSES.includes(order.status) ? order.status : 'nouvelle';
    return `<select class="status-select status-badge ${statusSlug(
      value
    )}" data-order-status-select data-row="${order.row}" aria-label="Statut de ${esc(
      order.id
    )}">
      ${STATUSES.map(
        (status) =>
          `<option value="${status}" ${
            status === value ? 'selected' : ''
          }>${esc(status)}</option>`
      ).join('')}
    </select>`;
  }

  function serializeItems(items) {
    return (items || [])
      .map((item) => ({
        variant: String(item.variant || '').trim(),
        quantity: Math.max(1, Math.round(Number(item.quantity) || 1)),
        custom: Boolean(item.custom),
        price: Number(item.price) || 0,
      }))
      .filter((item) => item.variant)
      .map((item) =>
        item.custom
          ? `(custom||${item.variant.replace(/\|\|/g, '|').replace(/[()]/g, '')}||${item.price})*${item.quantity}`
          : `(${item.variant})*${item.quantity}`
      )
      .join(', ');
  }

  function itemUnitPrice(item, variantUnitPrice) {
    return item && item.custom
      ? Number(item.price) || 0
      : Number(variantUnitPrice) || 0;
  }

  function itemsSubtotal(items, variantUnitPrice) {
    return Math.round(
      (items || []).reduce(
        (sum, item) =>
          sum +
          itemUnitPrice(item, variantUnitPrice) *
            (Number(item.quantity) || 0),
        0
      ) * 100
    ) / 100;
  }

  function buildOrderAddress({ code, wilaya, commune, type, detail }) {
    const head = [code, wilaya, commune]
      .map((part) => String(part || '').trim())
      .filter(Boolean)
      .join(' - ');
    const inside = String(detail || '').trim();
    if (!inside) return head;
    return `${head} (${type === 'bureau' ? `Bureau : ${inside}` : inside})`;
  }

  function stockBadge(stock, threshold) {
    if (stock === null || stock === undefined) {
      return '<span class="stock-badge">non synchronisé</span>';
    }
    if (Number(stock) <= 0) {
      return '<span class="stock-badge out">épuisé</span>';
    }
    if (Number(stock) <= (threshold || 5)) {
      return `<span class="stock-badge low">${stock} restants</span>`;
    }
    return `<span class="stock-badge ok">${stock} en stock</span>`;
  }

  function locationParts(raw) {
    const text = String(raw || '');
    const match = text.match(/^(.*?)\s*\(([\s\S]*)\)\s*$/);
    const head = match ? match[1] : text;
    const detail = match ? match[2].trim() : '';
    const parts = head.split(' - ').map((part) => part.trim()).filter(Boolean);
    let code = '';
    let wilaya = '';
    let commune = '';
    if (parts.length >= 3 && /^\d+$/.test(parts[0])) {
      code = parts[0];
      wilaya = parts[1];
      commune = parts.slice(2).join(' - ');
    } else {
      wilaya = parts[0] || '';
      commune = parts.slice(1).join(' - ');
    }
    const isStopdesk = /^\s*bureau\s*:/i.test(detail);
    const deskName = isStopdesk
      ? detail.replace(/^\s*bureau\s*:\s*/i, '').trim()
      : '';
    return {
      code,
      wilaya,
      commune,
      detail,
      isStopdesk,
      deskName,
    };
  }

  function deliveryInfo(order) {
    const location = locationParts(order.address);
    return {
      ...location,
      label: location.isStopdesk
        ? `Bureau : ${location.deskName}`.trim()
        : location.detail || order.address || 'Adresse non renseignée',
    };
  }

  function toast(message, type) {
    const holder = $('#adminToasts');
    if (!holder) return;
    const el = document.createElement('div');
    el.className = 'admin-toast' + (type === 'error' ? ' error' : '');
    el.innerHTML = `<svg class="icon"><use href="#${
      type === 'error' ? 'a-alert' : 'a-check'
    }"></use></svg><span>${esc(message)}</span>`;
    holder.appendChild(el);
    setTimeout(() => {
      el.classList.add('out');
      setTimeout(() => el.remove(), 320);
    }, 3800);
  }

  async function copyValue(value) {
    const text = String(value || '');
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      const area = document.createElement('textarea');
      area.value = text;
      document.body.appendChild(area);
      area.select();
      try {
        document.execCommand('copy');
      } catch {
        /* ignore */
      }
      area.remove();
    }
    toast('Copié ✓');
  }

  function openModal(html, wide) {
    $('#adminModalContent').innerHTML = html;
    $('#adminModal').classList.toggle('wide', Boolean(wide));
    $('#adminModalOverlay').classList.add('open');
    document.body.style.overflow = 'hidden';
  }

  function closeModal() {
    $('#adminModalOverlay').classList.remove('open');
    document.body.style.overflow = '';
  }

  let confirmResolve = null;
  function confirmAction(options) {
    const opts = options || {};
    return new Promise((resolve) => {
      confirmResolve = resolve;
      $('#adminConfirmTitle').textContent = opts.title || 'Confirmer l’action';
      $('#adminConfirmMessage').textContent = opts.message || '';
      $('#adminConfirmOk').textContent = opts.ok || 'Confirmer';
      $('#adminConfirmIcon').classList.toggle('danger', Boolean(opts.danger));
      $('#adminConfirmOverlay').classList.add('open');
    });
  }
  function resolveConfirm(value) {
    if (!confirmResolve) return;
    $('#adminConfirmOverlay').classList.remove('open');
    const resolve = confirmResolve;
    confirmResolve = null;
    resolve(value);
  }

  /* ------------------------------------------------------------------ */
  /* API                                                                 */
  /* ------------------------------------------------------------------ */

  function authHeaders(extra) {
    const headers = Object.assign(
      { 'Content-Type': 'application/json' },
      extra || {}
    );
    if (admin.token) headers.Authorization = 'Bearer ' + admin.token;
    return headers;
  }

  async function api(path, options) {
    const opts = options || {};
    let response;
    try {
      response = await fetch(API + path, {
        method: opts.method || 'GET',
        headers: authHeaders(opts.headers),
        body: opts.body ? JSON.stringify(opts.body) : undefined,
        cache: 'no-store',
      });
    } catch (error) {
      throw new Error(
        'Impossible de joindre le serveur. Vérifiez votre connexion et l’URL de l’API.'
      );
    }

    const text = await response.text();
    let data = {};
    try {
      data = text ? JSON.parse(text) : {};
    } catch {
      data = {};
    }

    if (response.status === 401 && path !== '/admin/login') {
      setLoggedOut();
      throw new Error('Session expirée, reconnectez-vous.');
    }
    if (!response.ok) {
      throw new Error(
        data.error ||
          data.message ||
          `Erreur ${response.status} (${response.statusText}).`
      );
    }
    return data;
  }

  function setLoggedOut() {
    admin.token = '';
    admin.data = null;
    localStorage.removeItem(TOKEN_KEY);
    $('#appView').hidden = true;
    $('#loginView').style.display = '';
    document.body.style.overflow = '';
  }

  function setLoggedIn() {
    $('#loginView').style.display = 'none';
    $('#appView').hidden = false;
  }

  async function loadData(silent) {
    if (!admin.token) return;
    if (!silent) {
      admin.loading = true;
      if (admin.section === 'dashboard') {
        $('#adminContent').innerHTML =
          '<div class="admin-empty"><div class="empty-illu"><svg class="icon"><use href="#a-refresh"></use></svg></div><h3>Chargement…</h3><p>Récupération des commandes et du stock.</p></div>';
      }
    }
    try {
      admin.data = await api('/admin/bootstrap');
      // Le backend trie déjà par date, mais on garantit l'ordre côté client
      // afin qu'une date modifiée repositionne toujours la commande.
      if (admin.data && Array.isArray(admin.data.orders)) {
        sortOrdersByDate(admin.data.orders);
      }
      render();
      updateChrome();
      maybeSyncYalidine();
    } catch (error) {
      toast(error.message, 'error');
      if (!admin.data) {
        $('#adminContent').innerHTML = errorState(error.message);
      }
    } finally {
      admin.loading = false;
    }
  }

  /* ------------------------------------------------------------------ */
  /* Synchronisation Yalidine                                            */
  /* ------------------------------------------------------------------ */

  function yalidineStatus() {
    return (admin.data && admin.data.status && admin.data.status.yalidine) || {};
  }

  function maybeSyncYalidine() {
    if (yalidineAutoSyncDone) return;
    if (!yalidineStatus().configured) return;
    yalidineAutoSyncDone = true;
    syncYalidine(false);
  }

  async function syncYalidine(force) {
    if (yalidineSyncing) return;
    yalidineSyncing = true;
    const button = force ? $('[data-action="sync-yalidine"]') : null;
    if (button) {
      button.disabled = true;
      button.dataset.label = button.innerHTML;
      button.innerHTML = 'Synchronisation…';
    }
    try {
      const result = await api('/admin/yalidine/sync', {
        method: 'POST',
        body: { force: Boolean(force) },
      });
      if (result.running) {
        if (force) toast('Synchronisation Yalidine déjà en cours…');
        return;
      }
      if (force || (!result.cached && (result.updated || 0) > 0)) {
        await loadData(true);
      }
      if (force) {
        const parts = [];
        if (typeof result.checked === 'number') {
          parts.push(`${result.checked} colis vérifiés`);
        }
        if (typeof result.updated === 'number') {
          parts.push(`${result.updated} mis à jour`);
        }
        if (result.notFound) parts.push(`${result.notFound} introuvables`);
        if (result.failed) parts.push(`${result.failed} en échec`);
        if (result.errors && result.errors.length) {
          parts.push(`${result.errors.length} erreur(s)`);
          console.warn('Yalidine sync:', result.errors);
        }
        toast(
          parts.length
            ? `Yalidine : ${parts.join(' · ')}`
            : 'Yalidine synchronisé ✓',
          result.errors && result.errors.length ? 'error' : undefined
        );
      }
    } catch (error) {
      if (force) toast(error.message, 'error');
    } finally {
      yalidineSyncing = false;
      if (button && button.isConnected) {
        button.disabled = false;
        if (button.dataset.label) button.innerHTML = button.dataset.label;
      }
    }
  }

  /* ------------------------------------------------------------------ */
  /* Données                                                             */
  /* ------------------------------------------------------------------ */

  function orders() {
    return (admin.data && admin.data.orders) || [];
  }

  function settings() {
    return (admin.data && admin.data.settings) || {};
  }

  function product() {
    return (admin.data && admin.data.product) || { variants: [] };
  }

  function stockState() {
    return (admin.data && admin.data.stock) || {
      rows: [],
      orphanRows: [],
      total: 0,
      low: 0,
      threshold: 5,
      synced: false,
      error: '',
    };
  }

  function messages() {
    return (admin.data && admin.data.messages) || [];
  }

  function promos() {
    return (admin.data && admin.data.promos) || [];
  }

  function bounds() {
    const now = new Date();
    const end = new Date(now);
    end.setHours(23, 59, 59, 999);
    if (admin.period === 'all') return { from: null, to: null, label: PERIODS.all };
    if (admin.period === 'custom') {
      const from = admin.customFrom ? new Date(admin.customFrom + 'T00:00:00') : null;
      const to = admin.customTo ? new Date(admin.customTo + 'T23:59:59') : null;
      return {
        from,
        to,
        label:
          (admin.customFrom ? shortDate(admin.customFrom) : '…') +
          ' → ' +
          (admin.customTo ? shortDate(admin.customTo) : '…'),
      };
    }
    if (admin.period === 'yesterday' || admin.period === 'dayBefore') {
      const offset = admin.period === 'yesterday' ? 1 : 2;
      const day = new Date(now);
      day.setDate(day.getDate() - offset);
      day.setHours(0, 0, 0, 0);
      const dayEnd = new Date(day);
      dayEnd.setHours(23, 59, 59, 999);
      return { from: day, to: dayEnd, label: PERIODS[admin.period] };
    }
    if (admin.period === 'week') {
      // Semaine calendaire en cours : lundi 00:00 → dimanche 23:59:59.999.
      const start = new Date(now);
      start.setDate(start.getDate() - ((start.getDay() + 6) % 7));
      start.setHours(0, 0, 0, 0);
      const weekEnd = new Date(start);
      weekEnd.setDate(start.getDate() + 6);
      weekEnd.setHours(23, 59, 59, 999);
      return { from: start, to: weekEnd, label: PERIODS.week };
    }
    if (admin.period === 'lastWeek') {
      // Semaine précédente : lundi 00:00 → dimanche 23:59:59.999 (local).
      const start = new Date(now);
      start.setDate(start.getDate() - ((start.getDay() + 6) % 7) - 7);
      start.setHours(0, 0, 0, 0);
      const weekEnd = new Date(start);
      weekEnd.setDate(start.getDate() + 6);
      weekEnd.setHours(23, 59, 59, 999);
      return { from: start, to: weekEnd, label: PERIODS.lastWeek };
    }
    if (admin.period === 'month') {
      // Mois en cours : du 1er 00:00 au dernier jour 23:59:59.999 (local).
      const start = new Date(now);
      start.setDate(1);
      start.setHours(0, 0, 0, 0);
      const monthEnd = new Date(now.getFullYear(), now.getMonth() + 1, 0);
      monthEnd.setHours(23, 59, 59, 999);
      return { from: start, to: monthEnd, label: PERIODS.month };
    }
    const start = new Date(now);
    start.setHours(0, 0, 0, 0);
    return { from: start, to: end, label: PERIODS[admin.period] };
  }

  function inRange(order) {
    const { from, to } = bounds();
    if (!order.date) return !from && !to;
    const time = new Date(order.date).getTime();
    if (from && time < from.getTime()) return false;
    if (to && time > to.getTime()) return false;
    return true;
  }

  function periodOrders() {
    return orders().filter(inRange);
  }

  function stats() {
    const list = periodOrders();
    const active = list.filter((order) => !isTerminalStatus(order.status));
    const revenue = active.reduce((sum, order) => sum + (Number(order.total) || 0), 0);
    const average = active.length ? revenue / active.length : 0;
    const delivered = active.filter((order) => order.status === 'livrée');
    const deliveredRevenue = delivered.reduce(
      (sum, order) => sum + (Number(order.total) || 0),
      0
    );
    const newOrders = list.filter((order) => order.status === 'nouvelle').length;
    const stock = stockState();
    return {
      list,
      active,
      revenue,
      average,
      delivered,
      deliveredRevenue,
      newOrders,
      stock,
    };
  }

  function orderStatusCounts() {
    const counts = {};
    STATUSES.forEach((status) => (counts[status] = 0));
    periodOrders().forEach((order) => {
      if (counts[order.status] === undefined) counts[order.status] = 0;
      counts[order.status] += 1;
    });
    return counts;
  }

  function findOrder(row) {
    return orders().find((order) => String(order.row) === String(row));
  }

  // Horodatage d'une commande, utilisé partout pour le tri et les périodes
  // (une seule source de vérité : order.date).
  function orderTimestamp(order) {
    if (!order || !order.date) return 0;
    const time = new Date(order.date).getTime();
    return Number.isFinite(time) ? time : 0;
  }

  // Tri chronologique : plus récente d'abord, puis numéro de ligne
  // décroissant pour départager deux commandes à la même date.
  function sortOrdersByDate(list) {
    list.sort((a, b) => {
      const diff = orderTimestamp(b) - orderTimestamp(a);
      if (diff) return diff;
      return (Number(b.row) || 0) - (Number(a.row) || 0);
    });
    return list;
  }

  // Applique immédiatement la commande renvoyée par l'API (optimiste), la
  // replace au bon endroit puis recalcule KPI, graphique et listes sans
  // attendre un aller-retour réseau supplémentaire.
  function applyOrderUpdate(updatedOrder) {
    if (!admin.data || !updatedOrder) return false;
    if (!Array.isArray(admin.data.orders)) admin.data.orders = [];
    const list = admin.data.orders;
    const index = list.findIndex(
      (order) => String(order.row) === String(updatedOrder.row)
    );
    if (index === -1) list.push(updatedOrder);
    else list[index] = updatedOrder;
    sortOrdersByDate(list);
    render();
    return true;
  }

  /* ------------------------------------------------------------------ */
  /* Compteurs animés                                                    */
  /* ------------------------------------------------------------------ */

  const counterMemory = new Map();
  const counterFrames = new Map();
  const reduceMotion =
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  function formatCounter(value, format, currency) {
    const number = Number(value) || 0;
    if (format === 'money') return money(number, currency);
    if (format === 'percent') return Math.round(number) + ' %';
    if (format === 'plain') return Math.round(number).toLocaleString('fr-FR');
    return String(Math.round(number));
  }

  // Anime un nombre depuis l'ancienne valeur affichée (mémoire par clé)
  // jusqu'à la nouvelle valeur cible, avec un easing doux.
  function animateCounter(node, key, from, to, format, currency) {
    // Annule l'éventuelle animation précédente de la même valeur (l'ancien
    // nœud peut avoir été remplacé par un nouveau rendu).
    const pending = key ? counterFrames.get(key) : 0;
    if (pending) cancelAnimationFrame(pending);
    if (node._counterFrame) cancelAnimationFrame(node._counterFrame);
    const target = Number(to) || 0;
    const start = Number(from) || 0;
    const write = (value) => {
      node.textContent = formatCounter(value, format, currency);
    };
    if (reduceMotion || Math.abs(target - start) < 0.5) {
      write(target);
      counterMemory.set(key, target);
      if (key) counterFrames.delete(key);
      return;
    }
    const duration = 700;
    const startedAt = performance.now();
    write(start);
    counterMemory.set(key, start);
    const tick = (now) => {
      const progress = Math.min(1, (now - startedAt) / duration);
      const eased = 1 - Math.pow(1 - progress, 3);
      const value = start + (target - start) * eased;
      write(value);
      counterMemory.set(key, value);
      if (progress < 1) {
        node._counterFrame = requestAnimationFrame(tick);
        if (key) counterFrames.set(key, node._counterFrame);
      } else {
        node._counterFrame = 0;
        if (key) counterFrames.delete(key);
        write(target);
        counterMemory.set(key, target);
      }
    };
    node._counterFrame = requestAnimationFrame(tick);
    if (key) counterFrames.set(key, node._counterFrame);
  }

  function initCounters(scope) {
    $$('[data-count]', scope || document).forEach((node) => {
      const key = node.dataset.countKey || '';
      const target = Number(node.dataset.count) || 0;
      const format = node.dataset.countFormat || 'int';
      const currency = node.dataset.countCurrency || undefined;
      const from = key && counterMemory.has(key) ? counterMemory.get(key) : 0;
      animateCounter(node, key, from, target, format, currency);
    });
  }

  /* ------------------------------------------------------------------ */
  /* Rendu global                                                        */
  /* ------------------------------------------------------------------ */

  const SECTION_META = {
    dashboard: ['Tableau de bord', 'Vue d’ensemble d’Eva’s Touch.'],
    orders: ['Commandes', 'Suivez, filtrez et mettez à jour les commandes.'],
    messages: ['Boîte de réception', 'Les messages reçus depuis la boutique.'],
    product: ['Produit', 'Nom, prix, photos et variantes de la boutique.'],
    stock: ['Stock & variantes', 'Quantités synchronisées avec Google Sheets.'],
    promos: ['Codes promo', 'Créez et gérez vos codes de réduction.'],
    settings: ['Réglages', 'Boutique, sécurité et sauvegarde.'],
  };

  function updateChrome() {
    const meta = SECTION_META[admin.section] || SECTION_META.dashboard;
    $('#pageTitle').textContent = meta[0];
    $('#pageSubtitle').textContent = meta[1];
    $$('.side-link[data-section]').forEach((link) => {
      link.classList.toggle('active', link.dataset.section === admin.section);
    });

    const newOrders = orders().filter((order) => order.status === 'nouvelle').length;
    const newMessages = messages().filter((message) => !message.read).length;
    const ordersPill = $('#sideOrdersCount');
    const messagesPill = $('#sideMessagesCount');
    ordersPill.hidden = !newOrders;
    ordersPill.textContent = newOrders;
    messagesPill.hidden = !newMessages;
    messagesPill.textContent = newMessages;
  }

  /* ------------------------------------------------------------------ */
  /* Onglets glissants (filter tabs)                                     */
  /* ------------------------------------------------------------------ */

  const filterGliderMemory = {};

  function filterTabsKey(bar) {
    if (bar.querySelector('[data-action="order-status"]')) return 'orders';
    if (bar.querySelector('[data-action="message-filter"]')) return 'messages';
    if (bar.querySelector('[data-action="chart-mode"]')) return 'chart';
    return bar.id || bar.className || 'filter-tabs';
  }

  function scrollFilterTabIntoView(bar, active, smooth) {
    const left = active.offsetLeft;
    const right = left + active.offsetWidth;
    const viewLeft = bar.scrollLeft;
    const viewRight = viewLeft + bar.clientWidth;
    if (left < viewLeft) {
      const target = Math.max(0, left - 8);
      if (smooth) bar.scrollTo({ left: target, behavior: 'smooth' });
      else bar.scrollLeft = target;
    } else if (right > viewRight) {
      const target = right - bar.clientWidth + 8;
      if (smooth) bar.scrollTo({ left: target, behavior: 'smooth' });
      else bar.scrollLeft = target;
    }
  }

  function initFilterTabGliders() {
    $$('.filter-tabs, .chart-switch').forEach((bar) => {
      const key = filterTabsKey(bar);
      let glider = Array.from(bar.children).find((child) =>
        child.classList.contains('filter-glider')
      );
      if (!glider) {
        glider = document.createElement('span');
        glider.className = 'filter-glider';
        glider.setAttribute('aria-hidden', 'true');
        bar.insertBefore(glider, bar.firstChild);
      }
      const active = bar.querySelector('.filter-tab.active, button.active');
      if (!active) {
        glider.style.opacity = '0';
        delete filterGliderMemory[key];
        return;
      }
      const target = {
        x: active.offsetLeft,
        y: active.offsetTop,
        width: active.offsetWidth,
        height: active.offsetHeight,
      };
      const previous = filterGliderMemory[key];
      const moved =
        previous &&
        (previous.x !== target.x ||
          previous.y !== target.y ||
          previous.width !== target.width ||
          previous.height !== target.height);

      if (moved) {
        // On repart de l'ancienne position puis on anime vers la nouvelle :
        // l'indicateur suit le clic même quand la barre est reconstruite.
        // Le reflow forcé déclenche la transition CSS sans dépendre de rAF
        // (qui peut être ralenti dans un onglet en arrière-plan).
        glider.style.transition = 'none';
        glider.style.width = previous.width + 'px';
        glider.style.height = previous.height + 'px';
        glider.style.transform = `translate(${previous.x}px, ${previous.y}px)`;
        glider.style.opacity = '1';
        void glider.offsetWidth;
        glider.style.transition = '';
        glider.style.width = target.width + 'px';
        glider.style.height = target.height + 'px';
        glider.style.transform = `translate(${target.x}px, ${target.y}px)`;
      } else {
        glider.style.transition = 'none';
        glider.style.width = target.width + 'px';
        glider.style.height = target.height + 'px';
        glider.style.transform = `translate(${target.x}px, ${target.y}px)`;
        glider.style.opacity = '1';
        void glider.offsetWidth;
        glider.style.transition = '';
      }
      filterGliderMemory[key] = target;
      scrollFilterTabIntoView(bar, active, Boolean(moved));
    });
  }

  let filterGliderResizeFrame = 0;

  function scheduleFilterTabGliders() {
    if (filterGliderResizeFrame) cancelAnimationFrame(filterGliderResizeFrame);
    filterGliderResizeFrame = requestAnimationFrame(() => {
      filterGliderResizeFrame = 0;
      initFilterTabGliders();
    });
  }

  function render() {
    if (!admin.data) return;
    if (admin.section === 'dashboard') renderDashboard();
    else if (admin.section === 'orders') renderOrders();
    else if (admin.section === 'messages') renderMessages();
    else if (admin.section === 'product') renderProduct();
    else if (admin.section === 'stock') renderStock();
    else if (admin.section === 'promos') renderPromos();
    else if (admin.section === 'settings') renderSettings();
    updateChrome();
  }

  function errorState(message) {
    return `<div class="admin-empty"><div class="empty-illu"><svg class="icon"><use href="#a-alert"></use></svg></div><h3>Connexion impossible</h3><p>${esc(
      message || 'Vérifiez le serveur et réessayez.'
    )}</p><button class="btn btn-gold" data-action="refresh">Réessayer</button></div>`;
  }

  function sheetsBanner() {
    const status = admin.data && admin.data.status && admin.data.status.sheets;
    if (status && !status.configured) {
      return `<div class="info-banner error"><svg class="icon"><use href="#a-alert"></use></svg><div><strong>Google Sheets non configuré.</strong> Les commandes et le stock ne peuvent pas être lus. ${esc(
        status.error || ''
      )}</div></div>`;
    }
    if (admin.data && admin.data.ordersError) {
      return `<div class="info-banner error"><svg class="icon"><use href="#a-alert"></use></svg><div><strong>Lecture des commandes impossible.</strong> ${esc(
        admin.data.ordersError
      )}</div></div>`;
    }
    return '';
  }

  /* ------------------------------------------------------------------ */
  /* Tableau de bord                                                     */
  /* ------------------------------------------------------------------ */

  function renderDashboard() {
    const s = stats();
    const stock = s.stock;
    const stockTotal = Number(stock.total) || 0;
    const stockLow = Number(stock.low) || 0;
    const counts = orderStatusCounts();
    const recent = s.list.slice(0, 6);
    const threshold = Number(settings().lowStockThreshold) || stock.threshold || 5;
    const lowRows = (stock.rows || [])
      .filter((row) => Number(row.stock) <= threshold)
      .sort((a, b) => a.stock - b.stock)
      .slice(0, 6);
    const variantByName = {};
    (product().variants || []).forEach((variant) => {
      variantByName[norm(variant.name)] = variant;
    });

    $('#adminContent').innerHTML = `
      ${sheetsBanner()}
      <div class="page-greeting">
        <div>
          <h2>Bonjour 🌸</h2>
          <p>Voici l’activité de la boutique sur la période sélectionnée.</p>
        </div>
        <div class="period-picker">
          <select class="admin-select" id="periodSelect" aria-label="Période">
            ${Object.keys(PERIODS)
              .map(
                (key) =>
                  `<option value="${key}" ${
                    admin.period === key ? 'selected' : ''
                  }>${esc(PERIODS[key])}</option>`
              )
              .join('')}
          </select>
        </div>
      </div>

      <div class="stat-grid">
        <article class="stat-card">
          <div class="stat-top">
            <div><div class="stat-label">Chiffre d’affaires</div><div class="stat-value" data-count="${s.revenue}" data-count-format="money" data-count-key="kpi-revenue">${money(
              s.revenue
            )}</div></div>
            <span class="stat-icon"><svg class="icon"><use href="#a-chart"></use></svg></span>
          </div>
          <div class="stat-foot"><strong data-count="${s.active.length}" data-count-key="kpi-revenue-count">${s.active.length}</strong> commande${
            s.active.length > 1 ? 's' : ''
          } validée${s.active.length > 1 ? 's' : ''} · ${esc(bounds().label)}</div>
        </article>
        <article class="stat-card">
          <div class="stat-top">
            <div><div class="stat-label">Commandes</div><div class="stat-value" data-count="${s.list.length}" data-count-key="kpi-orders">${s.list.length}</div></div>
            <span class="stat-icon"><svg class="icon"><use href="#a-receipt"></use></svg></span>
          </div>
          <div class="stat-foot"><strong data-count="${s.newOrders}" data-count-key="kpi-orders-new">${s.newOrders}</strong> nouvelle${
            s.newOrders > 1 ? 's' : ''
          } à traiter</div>
        </article>
        <article class="stat-card">
          <div class="stat-top">
            <div><div class="stat-label">Panier moyen</div><div class="stat-value" data-count="${s.average}" data-count-format="money" data-count-key="kpi-average">${money(
              s.average
            )}</div></div>
            <span class="stat-icon"><svg class="icon"><use href="#a-tag"></use></svg></span>
          </div>
          <div class="stat-foot"><strong data-count="${s.delivered.length}" data-count-key="kpi-delivered">${s.delivered.length}</strong> livrée${
            s.delivered.length > 1 ? 's' : ''
          } · <span data-count="${s.deliveredRevenue}" data-count-format="money" data-count-key="kpi-delivered-revenue">${money(
            s.deliveredRevenue
          )}</span> encaissés</div>
        </article>
        <article class="stat-card">
          <div class="stat-top">
            <div><div class="stat-label">Stock total</div><div class="stat-value">${
              stock.synced
                ? `<span data-count="${stockTotal}" data-count-key="kpi-stock">${stockTotal}</span>`
                : '—'
            }</div></div>
            <span class="stat-icon"><svg class="icon"><use href="#a-stock"></use></svg></span>
          </div>
          <div class="stat-foot">${
            stock.synced
              ? `<strong data-count="${stockLow}" data-count-key="kpi-stock-low">${stockLow}</strong> variante${
                  stockLow > 1 ? 's' : ''
                } en alerte (≤ ${threshold})`
              : 'Stock indisponible'
          }</div>
        </article>
      </div>

      <div class="dash-grid">
        <div class="dash-stack">
          <section class="panel">
            <div class="panel-head chart-panel-head">
              <div><h3>Chiffre d’affaires</h3><div class="panel-sub">${
                admin.chartMode === 'week'
                  ? 'Cette semaine, jour par jour'
                  : admin.chartMode === 'year'
                  ? 'Cette année, mois par mois'
                  : 'Les dernières années, année par année'
              }</div></div>
              <div class="panel-head-actions">
                <div class="chart-switch" role="tablist" aria-label="Vue du graphique">
                  <button type="button" class="${
                    admin.chartMode === 'week' ? 'active' : ''
                  }" data-action="chart-mode" data-mode="week" role="tab" aria-selected="${
                    admin.chartMode === 'week'
                  }">Cette semaine</button>
                  <button type="button" class="${
                    admin.chartMode === 'year' ? 'active' : ''
                  }" data-action="chart-mode" data-mode="year" role="tab" aria-selected="${
                    admin.chartMode === 'year'
                  }">Cette année</button>
                  <button type="button" class="${
                    admin.chartMode === 'years' ? 'active' : ''
                  }" data-action="chart-mode" data-mode="years" role="tab" aria-selected="${
                    admin.chartMode === 'years'
                  }">Les dernières années</button>
                </div>
                <button class="panel-link" data-action="section" data-section="orders">Tout voir</button>
              </div>
            </div>
            <div class="panel-body">${chartHtml(admin.chartMode)}</div>
          </section>

          <section class="panel">
            <div class="panel-head">
              <div><h3>Dernières commandes</h3><div class="panel-sub">${esc(
                bounds().label
              )}</div></div>
              <button class="panel-link" data-action="section" data-section="orders">Tout voir</button>
            </div>
            <div class="panel-body flush">
              ${recent.length ? recentOrdersTable(recent) : emptyInline('Aucune commande sur cette période.')}
            </div>
          </section>
        </div>

        <div class="dash-stack">
          <section class="panel">
            <div class="panel-head">
              <div><h3>Alertes stock</h3><div class="panel-sub">Seuil : ${threshold} pièces</div></div>
              <button class="panel-link" data-action="section" data-section="stock">Gérer</button>
            </div>
            <div class="panel-body">
              ${
                !stock.synced
                  ? emptyInline('Stock Google Sheets indisponible.')
                  : lowRows.length
                  ? `<div class="alert-list">${lowRows
                      .map((row) => {
                        const variant = variantByName[norm(row.name)] || {};
                        return `<div class="alert-row">
                          <img src="${esc(
                            variant.img ||
                              'https://ik.imagekit.io/evastouch/IMG_7212.PNG'
                          )}" alt="">
                          <div class="alert-info"><strong>${esc(
                            row.name
                          )}</strong><small>${stockBadge(
                          row.stock,
                          threshold
                        )}</small></div>
                        </div>`;
                      })
                      .join('')}</div>`
                  : emptyInline('Aucune alerte : le stock est confortable.')
              }
            </div>
          </section>

          <section class="panel">
            <div class="panel-head"><div><h3>Statuts</h3><div class="panel-sub">Répartition sur la période</div></div></div>
            <div class="panel-body">
              ${
                s.list.length
                  ? `<div class="category-bars">${STATUSES.map((status) => {
                      const count = counts[status] || 0;
                      const percent = s.list.length
                        ? Math.round((count / s.list.length) * 100)
                        : 0;
                      const slug = statusSlug(status);
                      return `<div><div class="category-bar-top"><span>${esc(
                        status
                      )}</span><span><span data-count="${count}" data-count-key="status-count-${slug}">${count}</span> · <span data-count="${percent}" data-count-key="status-percent-${slug}">${percent}</span>%</span></div><div class="category-bar-track"><div class="category-bar-fill" style="width:${percent}%"></div></div></div>`;
                    }).join('')}</div>`
                  : emptyInline('Aucune donnée sur cette période.')
              }
            </div>
          </section>

          <section class="panel">
            <div class="panel-head"><div><h3>Actions rapides</h3></div></div>
            <div class="panel-body">
              <div class="quick-actions">
                <button class="quick-action" data-action="section" data-section="orders"><svg class="icon"><use href="#a-receipt"></use></svg><strong>Commandes</strong><small>Filtrer et traiter</small></button>
                <button class="quick-action" data-action="section" data-section="stock"><svg class="icon"><use href="#a-stock"></use></svg><strong>Stock</strong><small>Mettre à jour</small></button>
                <button class="quick-action" data-action="new-promo"><svg class="icon"><use href="#a-tag"></use></svg><strong>Code promo</strong><small>Créer une remise</small></button>
                <button class="quick-action" data-action="section" data-section="settings"><svg class="icon"><use href="#a-settings"></use></svg><strong>Réglages</strong><small>Boutique & sécurité</small></button>
              </div>
            </div>
          </section>
        </div>
      </div>`;

    const select = $('#periodSelect');
    if (select) {
      select.addEventListener('change', () => {
        const value = select.value;
        if (value === 'custom') {
          openPeriodModal();
        } else {
          admin.period = value;
          renderDashboard();
        }
      });
    }
    initFilterTabGliders();
    initCounters();
  }

  function chartHtml(mode) {
    if (mode === 'year') return yearChartHtml();
    if (mode === 'years') return yearsChartHtml();
    return weekChartHtml();
  }

  function chartBarHtml(entry, max, keyPrefix, index) {
    const value = Math.round(Number(entry.value) || 0);
    return `<div class="chart-col">
          <strong${
            value
              ? ` data-count="${value}" data-count-format="plain" data-count-key="${keyPrefix}-${index}"`
              : ''
          }>${value ? value.toLocaleString('fr-FR') : ''}</strong>
          <div class="chart-bar-wrap"><div class="chart-bar" style="height:${
            value ? Math.max(6, Math.round((value / max) * 100)) : 3
          }%"></div></div>
          <small>${esc(entry.label)}</small>
        </div>`;
  }

  function weekChartHtml() {
    const now = new Date();
    const start = new Date(now);
    // Lundi de la semaine calendaire en cours.
    start.setDate(start.getDate() - ((start.getDay() + 6) % 7));
    start.setHours(0, 0, 0, 0);
    const days = [];
    for (let index = 0; index < 7; index += 1) {
      const date = new Date(start);
      date.setDate(start.getDate() + index);
      days.push({
        label: date.toLocaleDateString('fr-FR', { weekday: 'short' }),
        key: localDayKey(date),
        value: 0,
        count: 0,
      });
    }
    orders().forEach((order) => {
      if (!order.date || isTerminalStatus(order.status)) return;
      const orderDate = new Date(order.date);
      if (Number.isNaN(orderDate.getTime())) return;
      const key = localDayKey(orderDate);
      const day = days.find((entry) => entry.key === key);
      if (day) {
        day.value += Number(order.total) || 0;
        day.count += 1;
      }
    });
    const max = Math.max(...days.map((day) => day.value), 1);
    return `<div class="chart-bars">${days
      .map((day, index) => chartBarHtml(day, max, 'chart-week', index))
      .join('')}</div>`;
  }

  function yearsChartHtml() {
    const current = new Date().getFullYear();
    const columns = [];
    for (let offset = 5; offset >= 0; offset -= 1) {
      columns.push({ year: current - offset, label: String(current - offset), value: 0 });
    }
    orders().forEach((order) => {
      if (!order.date || isTerminalStatus(order.status)) return;
      const orderDate = new Date(order.date);
      if (Number.isNaN(orderDate.getTime())) return;
      const column = columns.find(
        (entry) => entry.year === orderDate.getFullYear()
      );
      if (column) column.value += Number(order.total) || 0;
    });
    const max = Math.max(...columns.map((column) => column.value), 1);
    return `<div class="chart-scroll"><div class="chart-bars chart-years">${columns
      .map((column, index) => chartBarHtml(column, max, 'chart-years', index))
      .join('')}</div></div>`;
  }

  function yearChartHtml() {
    const year = new Date().getFullYear();
    const labels = [
      'Jan',
      'Fév',
      'Mar',
      'Avr',
      'Mai',
      'Juin',
      'Juil',
      'Août',
      'Sep',
      'Oct',
      'Nov',
      'Déc',
    ];
    const months = labels.map((label) => ({
      label,
      value: 0,
      count: 0,
    }));
    orders().forEach((order) => {
      if (!order.date || isTerminalStatus(order.status)) return;
      const orderDate = new Date(order.date);
      if (
        Number.isNaN(orderDate.getTime()) ||
        orderDate.getFullYear() !== year
      ) {
        return;
      }
      const month = months[orderDate.getMonth()];
      if (!month) return;
      month.value += Number(order.total) || 0;
      month.count += 1;
    });
    const max = Math.max(...months.map((month) => month.value), 1);
    return `<div class="chart-scroll"><div class="chart-bars chart-year">${months
      .map((month, index) => chartBarHtml(month, max, 'chart-year', index))
      .join('')}</div></div>`;
  }

  function recentOrdersTable(list) {
    return `<div class="table-wrap"><table class="data-table">
      <thead><tr><th>N°</th><th>Client</th><th>Total</th><th>Statut</th></tr></thead>
      <tbody>${list
        .map(
          (order) => `<tr>
            <td><button class="panel-link" data-action="open-order" data-row="${
              order.row
            }" title="${esc(order.id)}">${esc(
            shortOrderNumber(order)
          )}</button><div class="table-muted">${esc(
            dateTime(order.date)
          )}</div></td>
            <td><div class="order-customer"><strong>${esc(
              order.name
            )}</strong><small>${esc(order.phone)}</small></div></td>
            <td class="num">${money(order.total, order.currency)}</td>
            <td>${statusBadge(order.status)}</td>
          </tr>`
        )
        .join('')}</tbody>
    </table></div>`;
  }

  function emptyInline(message) {
    return `<div class="admin-empty" style="padding:32px 16px"><p>${esc(
      message
    )}</p></div>`;
  }

  function openPeriodModal() {
    openModal(`
      <div class="modal-head"><h2>Période personnalisée</h2><p>Choisissez les dates de début et de fin.</p></div>
      <form id="periodForm" class="modal-body">
        <div class="form-grid">
          <div class="field"><label for="customFrom">Du</label><input type="date" id="customFrom" value="${esc(
            admin.customFrom
          )}" required></div>
          <div class="field"><label for="customTo">Au</label><input type="date" id="customTo" value="${esc(
            admin.customTo
          )}" required></div>
        </div>
        <div class="modal-footer"><button type="button" class="btn btn-outline" data-action="close-modal">Annuler</button><button type="submit" class="btn btn-gold">Appliquer</button></div>
      </form>`);
  }

  /* ------------------------------------------------------------------ */
  /* Commandes                                                           */
  /* ------------------------------------------------------------------ */

  function filteredOrders() {
    return orders().filter((order) => {
      if (!inRange(order)) return false;
      if (admin.orderStatus !== 'all' && order.status !== admin.orderStatus) return false;
      return true;
    });
  }

  function orderMatchesSearch(order) {
    const query = admin.orderSearch.trim().toLowerCase();
    if (!query) return true;
    return [
      order.id,
      shortOrderNumber(order),
      order.name,
      order.phone,
      order.address,
      order.products,
      order.tracking,
      order.status,
    ]
      .join(' ')
      .toLowerCase()
      .includes(query);
  }

  function renderOrders() {
    const list = filteredOrders();
    const counts = orderStatusCounts();
    const threshold = Number(settings().lowStockThreshold) || 5;

    $('#adminContent').innerHTML = `
      ${sheetsBanner()}
      <div class="page-greeting">
        <div><h2>Commandes</h2><p><span data-count="${list.length}" data-count-key="orders-page-count">${list.length}</span> commande${
          list.length > 1 ? 's' : ''
        } · ${esc(bounds().label)}${
          yalidineStatus().lastSync
            ? ` · Yalidine ${esc(timeAgo(yalidineStatus().lastSync))}`
            : ''
        }</p></div>
        <div class="orders-header-actions">
          ${
            yalidineStatus().configured
              ? `<button class="btn btn-outline btn-sm" data-action="sync-yalidine"><svg class="icon sm"><use href="#a-refresh"></use></svg> Synchroniser Yalidine</button>`
              : ''
          }
          <div class="period-picker">
            <select class="admin-select" id="ordersPeriod" aria-label="Période">
              ${Object.keys(PERIODS)
                .map(
                  (key) =>
                    `<option value="${key}" ${
                      admin.period === key ? 'selected' : ''
                    }>${esc(PERIODS[key])}</option>`
                )
                .join('')}
            </select>
          </div>
        </div>
      </div>

      <div class="admin-toolbar">
        <div class="admin-toolbar-left">
          <div class="search-field"><svg class="icon sm"><use href="#a-search"></use></svg><input type="search" id="orderSearchInput" placeholder="Nom, téléphone, n° de commande…" value="${esc(
            admin.orderSearch
          )}" aria-label="Rechercher une commande"></div>
          <div class="filter-tabs">
            <button class="filter-tab ${
              admin.orderStatus === 'all' ? 'active' : ''
            }" data-action="order-status" data-status="all">Toutes (<span data-count="${
              periodOrders().length
            }" data-count-key="orders-tab-all">${periodOrders().length}</span>)</button>
            ${STATUSES.map(
              (status) =>
                `<button class="filter-tab ${
                  admin.orderStatus === status ? 'active' : ''
                }" data-action="order-status" data-status="${status}">${esc(
                  status
                )} (<span data-count="${counts[status] || 0}" data-count-key="orders-tab-${statusSlug(
                  status
                )}">${counts[status] || 0}</span>)</button>`
            ).join('')}
          </div>
        </div>
        <div class="admin-toolbar-right">
          <span class="badge-total"><span data-count="${list.length}" data-count-key="orders-badge-total">${list.length}</span> résultat${
            list.length > 1 ? 's' : ''
          }</span>
        </div>
      </div>

      <div class="panel">
        <div class="panel-body flush">
          ${
            list.length
              ? `<div class="table-wrap"><table class="data-table" id="ordersTable">
                  <thead><tr><th>N°</th><th>Date</th><th>Client</th><th>Livraison</th><th>Articles</th><th class="num">Total</th><th>Statut</th><th>Suivi</th><th></th></tr></thead>
                  <tbody>${list.map((order) => orderRowHtml(order)).join('')}</tbody>
                </table></div>
                <div id="ordersTableEmpty" hidden>${emptyInline(
                  'Aucun résultat pour cette recherche.'
                )}</div>`
              : emptyOrders()
          }
        </div>
      </div>`;

    const period = $('#ordersPeriod');
    if (period) {
      period.addEventListener('change', () => {
        if (period.value === 'custom') openPeriodModal();
        else {
          admin.period = period.value;
          renderOrders();
        }
      });
    }

    const search = $('#orderSearchInput');
    if (search) {
      search.addEventListener('input', () => {
        admin.orderSearch = search.value;
        filterOrderRows();
      });
    }
    filterOrderRows();
    initFilterTabGliders();
    initCounters();
  }

  function emptyOrders() {
    return `<div class="admin-empty">
      <div class="empty-illu"><svg class="icon"><use href="#a-receipt"></use></svg></div>
      <h3>Aucune commande</h3>
      <p>${esc(
        admin.orderSearch
          ? 'Aucun résultat pour cette recherche.'
          : 'Les nouvelles commandes du site apparaîtront ici.'
      )}</p>
    </div>`;
  }

  function orderRowHtml(order) {
    const delivery = deliveryInfo(order);
    const items =
      order.items && order.items.length
        ? order.items
        : order.products
        ? [{ variant: order.products, quantity: 1 }]
        : [];
    const itemsHtml = items.length
      ? items
          .map(
            (item) =>
              `<span class="order-item-line">${esc(
                `${item.quantity}× ${item.variant}`
              )}${
                item.custom
                  ? ' <em class="order-item-custom-tag">perso</em>'
                  : ''
              }</span>`
          )
          .join('')
      : '<span class="table-muted">—</span>';
    const search = [
      order.id,
      shortOrderNumber(order),
      order.name,
      order.phone,
      order.address,
      order.products,
      order.tracking,
      order.status,
    ].join(' ');
    return `<tr data-order-item data-row="${
      order.row
    }" data-search="${esc(search)}" data-status="${esc(order.status)}">
      <td><button class="panel-link" data-action="open-order" data-row="${
        order.row
      }" title="${esc(order.id)}">${esc(shortOrderNumber(order))}</button></td>
      <td class="table-nowrap"><div>${esc(shortDate(order.date))}</div><div class="table-muted">${esc(
      dateTime(order.date)
    )}</div></td>
      <td><div class="order-customer"><strong>${esc(
        order.name
      )}</strong><small>${esc(order.phone || 'Téléphone manquant')}</small></div></td>
      <td class="delivery-cell">
        <div class="delivery-wilaya">${esc(delivery.wilaya || '—')}</div>
        <div class="delivery-commune">${esc(delivery.commune || '')}</div>
        <div class="delivery-detail" title="${esc(
          delivery.label
        )}">${esc(delivery.label)}</div>
      </td>
      <td><div class="order-items-list">${itemsHtml}</div></td>
      <td class="num">${money(order.total, order.currency)}</td>
      <td class="status-cell">${statusSelect(order)}</td>
      <td class="tracking-cell">${
        order.tracking
          ? `<button class="panel-link" data-action="copy" data-copy="${esc(
              order.tracking
            )}" title="Copier le numéro de suivi">${esc(order.tracking)}</button>`
          : '<span class="table-muted">—</span>'
      }</td>
      <td><div class="row-actions">
        <button class="row-btn" data-action="open-order" data-row="${
          order.row
        }" title="Voir la commande"><svg class="icon"><use href="#a-eye"></use></svg></button>
        ${
          order.tracking
            ? ''
            : `<button class="row-btn" data-action="send-yalidine" data-row="${order.row}" title="Envoyer vers Yalidine"><svg class="icon"><use href="#a-truck"></use></svg></button>`
        }
        ${
          order.status === 'nouvelle'
            ? `<button class="row-btn danger" data-action="delete-order" data-row="${order.row}" title="Supprimer"><svg class="icon"><use href="#a-trash"></use></svg></button>`
            : ''
        }
      </div></td>
    </tr>`;
  }

  function filterOrderRows() {
    let visible = 0;
    $$('[data-order-item]').forEach((row) => {
      const order = findOrder(row.dataset.row || row.dataset.search);
      const matches = order
        ? orderMatchesSearch(order)
        : String(row.dataset.search || '')
            .toLowerCase()
            .includes(admin.orderSearch.trim().toLowerCase());
      row.hidden = !matches;
      if (matches) visible += 1;
    });
    const empty = $('#ordersTableEmpty');
    if (empty) empty.hidden = visible > 0;
  }

  function openOrderDetail(row) {
    const order = findOrder(row);
    if (!order) {
      toast('Commande introuvable, actualisez la page.', 'error');
      return;
    }
    const delivery = deliveryInfo(order);
    const items = order.items && order.items.length
      ? order.items
      : [{ variant: order.products || 'Articles', quantity: 1 }];
    const threshold = Number(settings().lowStockThreshold) || 5;
    const totalQty = items.reduce(
      (sum, item) => sum + (Number(item.quantity) || 0),
      0
    );
    const unitPrice = Number(order.unitPrice) || 0;
    const deliveryFee = Number(order.deliveryFee) || 0;
    const variantUnitPrice = unitPrice || Number(product().price) || 0;
    const subtotal = itemsSubtotal(items, variantUnitPrice);

    openModal(`
      <div class="modal-head">
        <h2>${esc(order.id)}</h2>
        <p>${esc(dateTime(order.date))} · ${statusBadge(order.status)}</p>
      </div>
      <div class="modal-body">
        <div class="order-detail-grid">
          <div>
            <div class="detail-section">
              <h4>Articles</h4>
              ${items
                .map((item) => {
                  const variant = (product().variants || []).find(
                    (entry) => entry.name === item.variant
                  );
                  const custom = Boolean(item.custom);
                  const linePrice =
                    itemUnitPrice(item, variantUnitPrice) *
                    (Number(item.quantity) || 0);
                  return `<div class="order-item ${
                    custom ? 'order-item-custom' : ''
                  }">
                    ${
                      custom
                        ? `<span class="order-item-custom-icon"><svg class="icon"><use href="#a-star"></use></svg></span>`
                        : `<img src="${esc(
                            (variant && variant.img) ||
                              'https://ik.imagekit.io/evastouch/IMG_7212.PNG'
                          )}" alt="">`
                    }
                    <div class="order-item-info"><strong>${esc(
                      custom ? item.variant : variant ? product().name : item.variant
                    )}</strong><small>${
                      custom ? 'Article personnalisé' : esc(item.variant)
                    } · quantité ${item.quantity}</small></div>
                    <div class="order-item-price">${money(
                      linePrice,
                      order.currency
                    )}</div>
                  </div>`;
                })
                .join('')}
              <div class="order-totals">
                <div class="order-total-row"><span>Sous-total</span><span>${money(
                  subtotal,
                  order.currency
                )}</span></div>
                ${
                  deliveryFee
                    ? `<div class="order-total-row"><span>Frais de livraison</span><span>${money(
                        deliveryFee,
                        order.currency
                      )}</span></div>`
                    : ''
                }
                <div class="order-total-row grand"><span>Total encaissé</span><span>${money(
                  order.total,
                  order.currency
                )}</span></div>
              </div>
            </div>

            <div class="detail-section">
              <h4>Statut</h4>
              <div style="display:flex;align-items:center;gap:10px;margin-bottom:10px;flex-wrap:wrap">
                ${statusBadge(order.status)}
                ${
                  order.yalidineStatusLabel
                    ? `<span class="table-muted">Yalidine : ${esc(
                        order.yalidineStatusLabel
                      )}${
                        order.yalidineSyncedAt
                          ? ` · ${esc(timeAgo(order.yalidineSyncedAt))}`
                          : ''
                      }</span>`
                    : ''
                }
              </div>
              <div class="admin-toolbar" style="margin-bottom:0">
                <select class="admin-select" id="orderStatusSelect">
                  ${STATUSES.map(
                    (status) =>
                      `<option value="${status}" ${
                        order.status === status ? 'selected' : ''
                      }>${esc(status)}</option>`
                  ).join('')}
                </select>
                <button class="btn btn-gold btn-sm" data-action="save-order-status" data-row="${
                  order.row
                }">Mettre à jour</button>
              </div>
              <p class="hint" style="margin-top:8px">Une nouvelle commande arrive en « nouvelle » : passez-la manuellement en « en préparation ». Ensuite Yalidine met à jour « expédiée », « livrée » ou « retournée » automatiquement. Un retour ou une annulation manuelle reste prioritaire : les articles sont remis en stock et le total passe à 0 DZD. Réactiver la commande redécrémente le stock et restaure le total.</p>
            </div>

            <div class="detail-section">
              <h4>Note interne</h4>
              <div class="order-note-field">
                <textarea id="orderNote" placeholder="Ex. cliente rappelée, livraison reportée…">${esc(
                  order.note || ''
                )}</textarea>
                <div style="margin-top:8px"><button class="btn btn-outline btn-sm" data-action="save-order-note" data-row="${
                  order.row
                }">Enregistrer la note</button></div>
              </div>
            </div>
          </div>

          <div>
            <div class="customer-box">
              <div class="detail-label">Cliente</div>
              <strong>${esc(order.name)}</strong>
              <span>${esc(order.phone || 'Téléphone manquant')}</span>
              <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:10px">
                ${
                  order.phone
                    ? `<a class="btn btn-outline btn-sm" href="tel:${esc(
                        order.phone
                      )}"><svg class="icon sm"><use href="#a-phone"></use></svg> Appeler</a>
                       <button class="btn btn-outline btn-sm" data-action="copy" data-copy="${esc(
                         order.phone
                       )}"><svg class="icon sm"><use href="#a-copy"></use></svg> Copier</button>`
                    : ''
                }
              </div>
            </div>

            <div class="detail-section" style="margin-top:18px">
              <h4>Livraison</h4>
              <div class="detail-kv"><span>Wilaya</span><span>${esc(
                delivery.wilaya || '—'
              )}</span></div>
              <div class="detail-kv"><span>Commune</span><span>${esc(
                delivery.commune || '—'
              )}</span></div>
              <div class="detail-kv"><span>Type</span><span>${
                delivery.isStopdesk ? 'Bureau / Stop Desk' : 'À domicile'
              }</span></div>
              <div style="margin-top:8px;font-size:12.5px;line-height:1.55;color:var(--muted)">${esc(
                delivery.label || 'Adresse non renseignée'
              )}</div>
            </div>

            <div class="detail-section">
              <h4>Transporteur</h4>
              ${
                order.tracking
                  ? `<div class="tracking-box"><svg class="icon sm"><use href="#a-truck"></use></svg><code>${esc(
                      order.tracking
                    )}</code><button class="row-btn" data-action="copy" data-copy="${esc(
                      order.tracking
                    )}" title="Copier"><svg class="icon"><use href="#a-copy"></use></svg></button><a class="btn btn-outline btn-sm" href="https://yalidine.app/app/tracking.php?tracking=${encodeURIComponent(
                      order.tracking
                    )}" target="_blank" rel="noopener">Suivre <svg class="icon sm"><use href="#a-external"></use></svg></a></div>`
                  : `<p class="hint" style="margin-bottom:10px">Aucun colis Yalidine n’est encore associé à cette commande.</p>
                     <button class="btn btn-dark btn-sm" data-action="send-yalidine" data-row="${
                       order.row
                     }"><svg class="icon sm"><use href="#a-truck"></use></svg> Envoyer vers Yalidine</button>`
              }
            </div>

            <div class="detail-section">
              <h4>Zone sensible</h4>
              ${
                order.status === 'nouvelle'
                  ? `<button class="btn btn-danger btn-sm" data-action="delete-order" data-row="${
                      order.row
                    }"><svg class="icon sm"><use href="#a-trash"></use></svg> Supprimer la commande</button>
                     <p class="hint" style="margin-top:8px">La suppression retire la ligne de Google Sheets et remet les articles en stock.</p>`
                  : `<p class="hint">La suppression n’est possible que pour une commande au statut « nouvelle ».</p>`
              }
            </div>
          </div>
        </div>
        <div class="modal-footer">
          <button class="btn btn-outline" data-action="close-modal">Fermer</button>
          <button class="btn btn-dark" data-action="edit-order" data-row="${
            order.row
          }"><svg class="icon sm"><use href="#a-edit"></use></svg> Modifier la commande</button>
          <button class="btn btn-gold" data-action="save-order-status" data-row="${
            order.row
          }">Enregistrer le statut</button>
        </div>
      </div>`);
  }

  let orderEditItems = [];
  let orderEditItemsDirty = false;

  function openOrderEditor(row) {
    const order = findOrder(row);
    if (!order) {
      toast('Commande introuvable, actualisez la page.', 'error');
      return;
    }
    const delivery = deliveryInfo(order);
    const items =
      order.items && order.items.length
        ? order.items.map((item) => ({ ...item }))
        : [{ variant: order.products || 'Articles', quantity: 1 }];
    orderEditItems = items;
    orderEditItemsDirty = false;

    const productPrice = Number(product().price) || 0;
    const unitPrice = Number(order.unitPrice) || productPrice;
    const itemsTotal = itemsSubtotal(items, unitPrice);
    const derivedFee = Math.max(
      0,
      Math.round((order.total - itemsTotal) * 100) / 100
    );
    const deliveryFee = Number(order.deliveryFee) || derivedFee;
    const computed = Math.round((itemsTotal + deliveryFee) * 100) / 100;
    const forceTotal =
      order.totalOverride === true || Math.abs(computed - order.total) > 0.01;
    const total = forceTotal ? order.total : computed;
    const detail = delivery.isStopdesk ? '' : delivery.detail;
    const dateValue = datetimeLocalValue(order.date);
    const trackingValue = order.tracking || '';

    openModal(
      `<div class="modal-head">
        <h2>Modifier ${esc(order.id)}</h2>
        <p>Corrigez les articles, les montants et les informations de livraison.</p>
      </div>
      <form id="orderEditForm" class="modal-body" data-row="${
        order.row
      }" data-original-date="${esc(dateValue)}" data-original-tracking="${esc(
        trackingValue
      )}" novalidate>
        <div class="form-section">
          <div class="form-section-head"><div><h3>Commande</h3><p>Date de la commande et numéro de suivi éventuel.</p></div></div>
          <div class="form-grid">
            <div class="field"><label for="editOrderDate">Date de commande</label><input id="editOrderDate" type="datetime-local" value="${esc(
              dateValue
            )}"></div>
            <div class="field"><label for="editOrderTracking">Tracking / Numéro de suivi</label><input id="editOrderTracking" value="${esc(
              trackingValue
            )}" maxlength="80" placeholder="Ex. YAL-…"></div>
          </div>
        </div>

        <div class="form-section">
          <div class="form-section-head"><div><h3>Client &amp; livraison</h3><p>Nom, téléphone et adresse utilisés pour la livraison.</p></div></div>
          <div class="form-grid">
            <div class="field"><label for="editOrderName">Nom</label><input id="editOrderName" value="${esc(
              order.name
            )}" required maxlength="120"></div>
            <div class="field"><label for="editOrderPhone">Téléphone</label><input id="editOrderPhone" value="${esc(
              order.phone
            )}" required maxlength="30"></div>
            <div class="field"><label for="editOrderWilaya">Wilaya</label><select id="editOrderWilaya" required>
              <option value="${esc(delivery.code || '')}" data-code="${esc(
                delivery.code
              )}" data-name="${esc(delivery.wilaya)}" selected>${esc(
                delivery.wilaya || 'Chargement…'
              )}</option>
            </select></div>
            <div class="field"><label for="editOrderCommune">Commune</label><select id="editOrderCommune" required>
              <option value="" data-name="${esc(delivery.commune)}" selected>${esc(
                delivery.commune || 'Chargement…'
              )}</option>
            </select></div>
            <div class="field"><label for="editOrderType">Type de livraison</label><select id="editOrderType">
              <option value="domicile" ${
                delivery.isStopdesk ? '' : 'selected'
              }>À domicile</option>
              <option value="bureau" ${
                delivery.isStopdesk ? 'selected' : ''
              }>Bureau / Stop Desk</option>
            </select></div>
            <div class="field full"><label for="${
              delivery.isStopdesk ? 'editOrderDesk' : 'editOrderDetail'
            }" id="editOrderDetailLabel">${
              delivery.isStopdesk
                ? 'Bureau / agence'
                : 'Adresse complète'
            }</label><input id="editOrderDetail" value="${esc(
              detail
            )}" maxlength="300" placeholder="Rue, quartier, repère…" ${
              delivery.isStopdesk ? 'hidden' : ''
            }><select id="editOrderDesk" ${
              delivery.isStopdesk ? '' : 'hidden'
            }><option value="" data-name="${esc(
              delivery.deskName
            )}" selected>${esc(delivery.deskName || 'Chargement…')}</option></select><input type="hidden" id="editOrderCode" value="${esc(
              delivery.code
            )}"></div>
          </div>
        </div>

        <div class="form-section">
          <div class="form-section-head"><div><h3>Articles</h3><p>Variantes et quantités. Le stock sera ajusté automatiquement, sauf pour les articles personnalisés.</p></div>
            <div class="order-add-wrap">
              <button type="button" class="btn btn-outline btn-sm" data-action="toggle-order-add"><svg class="icon sm"><use href="#a-plus"></use></svg> Ajouter</button>
              <div class="order-add-menu" id="orderAddMenu" hidden>
                <button type="button" data-action="add-order-item">Variante existante</button>
                <button type="button" data-action="add-custom-item">Article personnalisé</button>
              </div>
            </div>
          </div>
          <div id="orderEditItems" class="order-edit-items"></div>
        </div>

        <div class="form-section">
          <div class="form-section-head"><div><h3>Montants</h3><p>Prix unitaire, frais de livraison et total encaissé.</p></div></div>
          <div class="form-grid">
            <div class="field"><label for="editOrderUnitPrice">Prix unitaire (DZD)</label><input id="editOrderUnitPrice" type="number" min="0" step="0.01" value="${esc(
              unitPrice
            )}"></div>
            <div class="field"><label for="editOrderDeliveryFee">Frais de livraison (DZD)</label><input id="editOrderDeliveryFee" type="number" min="0" step="0.01" value="${esc(
              deliveryFee
            )}"></div>
            <div class="field"><label for="editOrderTotal">Total encaissé (DZD)</label><input id="editOrderTotal" type="number" min="0" step="0.01" value="${esc(
              total
            )}"></div>
            <div class="field full">
              <label class="order-edit-force"><input type="checkbox" id="editOrderForceTotal" ${
                forceTotal ? 'checked' : ''
              }> Forcer manuellement le total</label>
              <div class="order-edit-recalc"><button type="button" class="btn btn-outline btn-sm" data-action="recalc-order-total">Recalculer le total</button><span class="hint">Total calculé : <strong id="editOrderComputedTotal">${money(
                computed,
                order.currency
              )}</strong></span></div>
            </div>
          </div>
        </div>

        <div class="modal-footer">
          <button type="button" class="btn btn-outline" data-action="close-modal">Annuler</button>
          <button type="button" class="btn btn-outline" data-action="open-order" data-row="${
            order.row
          }">Retour au détail</button>
          <button type="submit" class="btn btn-gold">Enregistrer les modifications</button>
        </div>
      </form>`,
      true
    );
    renderOrderEditItems();
    updateOrderEditTotal();
    initOrderEditLocation(delivery);
  }

  function renderOrderEditItems() {
    const holder = $('#orderEditItems');
    if (!holder) return;
    const variantNames = (product().variants || [])
      .map((variant) => variant.name)
      .filter(Boolean);
    const names = [
      ...new Set([
        ...variantNames,
        ...orderEditItems
          .filter((item) => !item.custom)
          .map((item) => item.variant)
          .filter(Boolean),
      ]),
    ];
    if (!names.length) names.push('Articles');
    holder.innerHTML = orderEditItems
      .map((item, index) => {
        if (item.custom) {
          return `<div class="order-edit-item-row order-edit-item-row-custom" data-edit-item data-custom="1">
            <input type="text" data-edit-custom-name value="${esc(
              item.variant
            )}" placeholder="Nom de l’article personnalisé" aria-label="Nom de l’article personnalisé ${index + 1}" maxlength="120">
            <input type="number" min="0" step="0.01" data-edit-custom-price value="${Number(
              item.price
            ) || 0}" placeholder="Prix" aria-label="Prix unitaire de l’article personnalisé ${index + 1}">
            <input type="number" min="1" step="1" data-edit-qty value="${Math.max(
              1,
              Number(item.quantity) || 1
            )}" aria-label="Quantité ${index + 1}">
            <button type="button" class="row-btn danger" data-action="remove-order-item" data-index="${index}" title="Supprimer l’article"><svg class="icon"><use href="#a-trash"></use></svg></button>
          </div>`;
        }
        return `<div class="order-edit-item-row" data-edit-item>
          <select data-edit-variant aria-label="Variante ${index + 1}">
            ${names
              .map(
                (name) =>
                  `<option value="${esc(name)}" ${
                    name === item.variant ? 'selected' : ''
                  }>${esc(name)}</option>`
              )
              .join('')}
          </select>
          <input type="number" min="1" step="1" data-edit-qty value="${Math.max(
            1,
            Number(item.quantity) || 1
          )}" aria-label="Quantité ${index + 1}">
          <button type="button" class="row-btn danger" data-action="remove-order-item" data-index="${index}" title="Supprimer l’article"><svg class="icon"><use href="#a-trash"></use></svg></button>
        </div>`;
      })
      .join('');
  }

  function readOrderEditItems() {
    return $$('[data-edit-item]')
      .map((row) => {
        const qty = row.querySelector('[data-edit-qty]');
        const quantity = Math.max(
          1,
          Math.round(Number(qty && qty.value) || 1)
        );
        if (row.dataset.custom === '1') {
          const name = row.querySelector('[data-edit-custom-name]');
          const price = row.querySelector('[data-edit-custom-price]');
          return {
            variant: name ? name.value.trim() : '',
            quantity,
            custom: true,
            price: Number(price && price.value) || 0,
          };
        }
        const select = row.querySelector('[data-edit-variant]');
        return {
          variant: select ? select.value : '',
          quantity,
        };
      })
      .filter((item) => item.custom || item.variant);
  }

  function updateOrderEditTotal() {
    const totalInput = $('#editOrderTotal');
    const forceInput = $('#editOrderForceTotal');
    const computedLabel = $('#editOrderComputedTotal');
    if (!totalInput || !forceInput || !computedLabel) return;
    const items = readOrderEditItems();
    const unitPrice = Number($('#editOrderUnitPrice')?.value) || 0;
    const deliveryFee = Number($('#editOrderDeliveryFee')?.value) || 0;
    const computed =
      Math.round((itemsSubtotal(items, unitPrice) + deliveryFee) * 100) / 100;
    computedLabel.textContent = money(computed, settings().currency || 'DZD');
    if (!forceInput.checked) {
      totalInput.value = computed;
    }
  }

  const locationCache = {
    wilayas: null,
    communes: new Map(),
    centers: new Map(),
  };

  async function publicApi(path) {
    const response = await fetch(API + path, { cache: 'no-store' });
    const text = await response.text();
    let data = {};
    try {
      data = text ? JSON.parse(text) : {};
    } catch {
      data = {};
    }
    if (!response.ok || data.success === false) {
      throw new Error(
        data.error ||
          data.message ||
          `Erreur ${response.status} (${response.statusText}).`
      );
    }
    return data.data || [];
  }

  function setSelectOptions(select, entries, selectedName, selectedCode, placeholder) {
    if (!select) return null;
    const list = entries.slice();
    const match = list.findIndex(
      (entry) =>
        (selectedCode && String(entry.code || '') === String(selectedCode)) ||
        (selectedName && norm(entry.name) === norm(selectedName))
    );
    let selected = match >= 0 ? list[match] : null;
    if (!selected && selectedName) {
      selected = {
        value: selectedCode || selectedName,
        name: selectedName,
        code: selectedCode || '',
        label: selectedName,
      };
      list.unshift(selected);
    }
    const placeholderOption =
      !selected && placeholder
        ? `<option value="" selected disabled>${esc(placeholder)}</option>`
        : '';
    select.innerHTML =
      placeholderOption +
      (list.length
        ? list
            .map(
              (entry) =>
                `<option value="${esc(entry.value)}" data-name="${esc(
                  entry.name
                )}" data-code="${esc(entry.code || '')}" ${
                  selected && entry === selected ? 'selected' : ''
                }>${esc(entry.label || entry.name)}</option>`
            )
            .join('')
        : placeholder
        ? ''
        : '<option value="">Aucun résultat</option>');
    if (selected) select.value = String(selected.value);
    return selected;
  }

  async function loadOrderEditWilayas(delivery) {
    const select = $('#editOrderWilaya');
    if (!select) return null;
    try {
      if (!locationCache.wilayas) {
        locationCache.wilayas = await publicApi('/wilayas');
      }
      const entries = locationCache.wilayas.map((wilaya) => ({
        value: wilaya.id,
        name: wilaya.name,
        code: wilaya.id,
        label: `${wilaya.id} - ${wilaya.name}`,
      }));
      return setSelectOptions(
        select,
        entries,
        delivery.wilaya,
        delivery.code,
        'Sélectionnez une wilaya'
      );
    } catch (error) {
      toast(`Wilayas indisponibles : ${error.message}`, 'error');
      return null;
    }
  }

  async function loadOrderEditCommunes(wilayaId, selectedName) {
    const select = $('#editOrderCommune');
    if (!select) return;
    if (!wilayaId) {
      select.innerHTML = '<option value="">Sélectionnez une wilaya</option>';
      return;
    }
    select.innerHTML = '<option value="">Chargement…</option>';
    try {
      const key = String(wilayaId);
      if (!locationCache.communes.has(key)) {
        locationCache.communes.set(
          key,
          await publicApi('/communes?wilaya_id=' + encodeURIComponent(key))
        );
      }
      const entries = locationCache.communes.get(key).map((commune) => ({
        value: commune.id,
        name: commune.name,
        code: commune.id,
      }));
      setSelectOptions(
        select,
        entries,
        selectedName,
        '',
        'Sélectionnez une commune'
      );
    } catch (error) {
      select.innerHTML = '<option value="">Commune indisponible</option>';
      toast(`Communes indisponibles : ${error.message}`, 'error');
    }
  }

  async function loadOrderEditCenters(communeId, selectedName) {
    const select = $('#editOrderDesk');
    if (!select) return;
    if (!communeId) {
      select.innerHTML = '<option value="">Sélectionnez une commune</option>';
      return;
    }
    select.innerHTML = '<option value="">Chargement…</option>';
    try {
      const key = String(communeId);
      if (!locationCache.centers.has(key)) {
        locationCache.centers.set(
          key,
          await publicApi('/centers?commune_id=' + encodeURIComponent(key))
        );
      }
      const entries = locationCache.centers.get(key).map((center) => ({
        value: center.center_id,
        name: center.name,
        code: center.center_id,
      }));
      if (!entries.length) {
        select.innerHTML =
          '<option value="">Aucun bureau disponible pour cette commune</option>';
        return;
      }
      setSelectOptions(
        select,
        entries,
        selectedName,
        '',
        'Sélectionnez un bureau / une agence'
      );
    } catch (error) {
      select.innerHTML = '<option value="">Bureau indisponible</option>';
      toast(`Bureaux indisponibles : ${error.message}`, 'error');
    }
  }

  function updateOrderEditDeliveryFields() {
    const isBureau = $('#editOrderType')?.value === 'bureau';
    const label = $('#editOrderDetailLabel');
    const detail = $('#editOrderDetail');
    const desk = $('#editOrderDesk');
    if (label) {
      label.textContent = isBureau ? 'Bureau / agence' : 'Adresse complète';
      label.setAttribute(
        'for',
        isBureau ? 'editOrderDesk' : 'editOrderDetail'
      );
    }
    if (detail) detail.hidden = isBureau;
    if (desk) desk.hidden = !isBureau;
  }

  async function initOrderEditLocation(delivery) {
    const wilaya = await loadOrderEditWilayas(delivery);
    const wilayaSelect = $('#editOrderWilaya');
    if (!wilayaSelect) return;
    const wilayaId =
      (wilaya && wilaya.code) ||
      wilayaSelect.selectedOptions[0]?.value ||
      delivery.code ||
      '';
    await loadOrderEditCommunes(wilayaId, delivery.commune);
    const communeSelect = $('#editOrderCommune');
    const communeId = communeSelect?.selectedOptions[0]?.value || '';
    await loadOrderEditCenters(communeId, delivery.deskName);
    updateOrderEditDeliveryFields();
  }

  async function saveOrderEdits(form) {
    const row = form.dataset.row;
    const items = readOrderEditItems();
    if (!items.length) {
      toast('Ajoutez au moins un article.', 'error');
      return;
    }
    if (items.some((item) => item.custom && !item.variant)) {
      toast('Renseignez le nom de chaque article personnalisé.', 'error');
      return;
    }
    const name = $('#editOrderName').value.trim();
    const phone = $('#editOrderPhone').value.trim();
    const wilayaOption = $('#editOrderWilaya').selectedOptions[0];
    const communeOption = $('#editOrderCommune').selectedOptions[0];
    const wilaya = (wilayaOption?.dataset.name || wilayaOption?.textContent || '').trim();
    const commune = (communeOption?.dataset.name || communeOption?.textContent || '').trim();
    const type = $('#editOrderType').value;
    const deskOption = $('#editOrderDesk').selectedOptions[0];
    const detail =
      type === 'bureau'
        ? (deskOption?.dataset.name || deskOption?.textContent || '').trim()
        : $('#editOrderDetail').value.trim();
    const code = (wilayaOption?.dataset.code || $('#editOrderCode').value || '').trim();
    const address = buildOrderAddress({
      code,
      wilaya,
      commune,
      type,
      detail,
    });
    if (!name || !phone) {
      toast('Le nom et le téléphone sont obligatoires.', 'error');
      return;
    }
    if (!wilaya || !commune) {
      toast('La wilaya et la commune sont obligatoires.', 'error');
      return;
    }
    if (!detail) {
      toast(
        type === 'bureau'
          ? 'Sélectionnez un bureau / une agence.'
          : 'Indiquez l’adresse de livraison.',
        'error'
      );
      return;
    }
    const unitPrice = Number($('#editOrderUnitPrice').value) || 0;
    const deliveryFee = Number($('#editOrderDeliveryFee').value) || 0;
    const forceTotal = $('#editOrderForceTotal').checked;
    const total = forceTotal
      ? Number($('#editOrderTotal').value) || 0
      : Math.round((itemsSubtotal(items, unitPrice) + deliveryFee) * 100) / 100;

    const dateInput = $('#editOrderDate');
    const dateValue = dateInput ? dateInput.value : '';
    const trackingInput = $('#editOrderTracking');
    const trackingValue = trackingInput ? trackingInput.value.trim() : '';

    let orderDate = null;
    if (dateValue && dateValue !== form.dataset.originalDate) {
      orderDate = datetimeLocalToIso(dateValue);
      if (!orderDate) {
        toast('La date de commande est invalide.', 'error');
        return;
      }
    }
    const trackingChanged =
      trackingValue !== (form.dataset.originalTracking || '');

    try {
      const body = {
        name,
        phone,
        address,
        price: total,
        unitPrice,
        deliveryFee,
        totalOverride: forceTotal,
      };
      if (orderDate) body.date = orderDate;
      if (trackingChanged) body.tracking = trackingValue;
      if (orderEditItemsDirty) {
        body.items = items;
        body.products = serializeItems(items);
      }
      const result = await api('/admin/orders/' + row, {
        method: 'PUT',
        body,
      });
      if (result.warnings && result.warnings.length) {
        toast(result.warnings.join(' '), 'error');
      } else {
        toast('Commande mise à jour ✓');
        // Applique tout de suite la version confirmée par l'API : la date et
        // le tracking ne réapparaissent pas avec leur ancienne valeur, et la
        // commande se replace dans la bonne période / le bon ordre.
        applyOrderUpdate(result.order);
      }
      closeModal();
      await loadData(true);
    } catch (error) {
      toast(error.message, 'error');
    }
  }

  async function changeOrderStatus(row, status, select) {
    const order = findOrder(row);
    if (!order) return;
    const previous = order.status;
    if (previous === status) return;
    if (isTerminalStatus(status)) {
      const ok = await confirmTerminalStatus(status);
      if (!ok) {
        if (select) select.value = previous;
        return;
      }
    }
    if (select) {
      select.disabled = true;
      select.classList.add('saving');
    }
    try {
      const result = await api('/admin/orders/' + row, {
        method: 'PUT',
        body: { status },
      });
      if (result.warnings && result.warnings.length) {
        toast(result.warnings.join(' '), 'error');
      } else {
        toast('Statut mis à jour ✓');
        applyOrderUpdate(result.order);
      }
      await loadData(true);
    } catch (error) {
      toast(error.message, 'error');
      if (select) {
        select.value = previous;
      }
    } finally {
      if (select && select.isConnected) {
        select.disabled = false;
        select.classList.remove('saving');
      }
    }
  }

  /* ------------------------------------------------------------------ */
  /* Messages                                                            */
  /* ------------------------------------------------------------------ */

  function renderMessages() {
    const list = messages().filter((message) => {
      if (admin.messageFilter === 'unread') return !message.read;
      if (admin.messageFilter === 'read') return message.read;
      return true;
    });
    const unread = messages().filter((message) => !message.read).length;

    $('#adminContent').innerHTML = `
      <div class="page-greeting">
        <div><h2>Boîte de réception</h2><p><span data-count="${unread}" data-count-key="messages-unread-title">${unread}</span> message${
          unread > 1 ? 's' : ''
        } non lu${unread > 1 ? 's' : ''}</p></div>
        <button class="btn btn-outline btn-sm" data-action="mark-all-read" ${
          unread ? '' : 'disabled'
        }><svg class="icon sm"><use href="#a-check"></use></svg> Tout marquer comme lu</button>
      </div>

      <div class="admin-toolbar">
        <div class="admin-toolbar-left">
          <div class="filter-tabs">
            <button class="filter-tab ${
              admin.messageFilter === 'all' ? 'active' : ''
            }" data-action="message-filter" data-filter="all">Tous (<span data-count="${
              messages().length
            }" data-count-key="messages-tab-all">${messages().length}</span>)</button>
            <button class="filter-tab ${
              admin.messageFilter === 'unread' ? 'active' : ''
            }" data-action="message-filter" data-filter="unread">Non lus (<span data-count="${unread}" data-count-key="messages-tab-unread">${unread}</span>)</button>
            <button class="filter-tab ${
              admin.messageFilter === 'read' ? 'active' : ''
            }" data-action="message-filter" data-filter="read">Lus (<span data-count="${
              messages().length - unread
            }" data-count-key="messages-tab-read">${
              messages().length - unread
            }</span>)</button>
          </div>
        </div>
      </div>

      ${
        list.length
          ? `<div class="message-list">${list.map(messageCard).join('')}</div>`
          : `<div class="panel"><div class="panel-body">
              <div class="admin-empty inbox-note">
                <div class="empty-illu"><svg class="icon"><use href="#a-mail"></use></svg></div>
                <h3>Aucun message</h3>
                <p>La boîte de réception est prête. Elle affichera ici les messages envoyés depuis la boutique lorsque le formulaire de contact sera activé.</p>
              </div>
            </div></div>`
      }`;

    initFilterTabGliders();
    initCounters();
  }

  function messageCard(message) {
    return `<article class="message-card ${message.read ? '' : 'unread'}">
      <div class="message-head">
        <div class="message-avatar">${esc(initials(message.name))}</div>
        <div class="message-who"><strong>${esc(message.name)}</strong><small>${esc(
      dateTime(message.createdAt)
    )}</small></div>
        <span class="message-state ${message.read ? '' : 'new'}">${
      message.read ? 'lu' : 'nouveau'
    }</span>
      </div>
      <div class="message-contact">
        ${message.phone ? `<a href="tel:${esc(message.phone)}"><svg class="icon"><use href="#a-phone"></use></svg>${esc(message.phone)}</a>` : ''}
        ${message.email ? `<a href="mailto:${esc(message.email)}"><svg class="icon"><use href="#a-mail"></use></svg>${esc(message.email)}</a>` : ''}
      </div>
      <p class="message-body">${esc(message.message)}</p>
      <div class="message-actions">
        <button class="btn btn-outline btn-sm" data-action="toggle-message" data-id="${esc(
          message.id
        )}" data-read="${message.read ? '0' : '1'}">${
      message.read ? 'Marquer non lu' : 'Marquer lu'
    }</button>
        <button class="btn btn-danger btn-sm" data-action="delete-message" data-id="${esc(
          message.id
        )}">Supprimer</button>
      </div>
    </article>`;
  }

  /* ------------------------------------------------------------------ */
  /* Produit                                                             */
  /* ------------------------------------------------------------------ */

  function renderProduct() {
    const item = product();
    const variants = item.variants || [];
    const threshold = Number(settings().lowStockThreshold) || 5;
    const firstImage =
      (variants[0] && variants[0].img) ||
      'https://ik.imagekit.io/evastouch/IMG_7212.PNG';

    $('#adminContent').innerHTML = `
      ${sheetsBanner()}
      <div class="page-greeting">
        <div><h2>Produit</h2><p>La fiche affichée sur la boutique Eva’s Touch.</p></div>
        <button class="btn btn-gold" data-action="edit-product"><svg class="icon sm"><use href="#a-edit"></use></svg> Modifier</button>
      </div>

      <section class="panel">
        <div class="panel-body">
          <div class="product-hero">
            <div class="product-hero-media"><img src="${esc(
              firstImage
            )}" alt="${esc(item.name || 'Produit')}"></div>
            <div class="product-hero-info">
              <h3>${esc(item.name || 'Produit')}</h3>
              <div class="product-price">${money(item.price)}</div>
              <p>${esc(item.description || 'Aucune description.')}</p>
              <div class="product-meta">
                <span>${variants.length} variante${variants.length > 1 ? 's' : ''}</span>
                <span>${variants.filter((variant) => Number(variant.stock) > 0).length} disponible${
                  variants.filter((variant) => Number(variant.stock) > 0).length > 1 ? 's' : ''
                }</span>
                <span>Seuil ${threshold}</span>
              </div>
              <div style="margin-top:16px;display:flex;gap:10px;flex-wrap:wrap">
                <button class="btn btn-outline btn-sm" data-action="section" data-section="stock">Gérer le stock</button>
                <a class="btn btn-outline btn-sm" href="./" target="_blank" rel="noopener">Voir la boutique <svg class="icon sm"><use href="#a-external"></use></svg></a>
              </div>
            </div>
          </div>
        </div>
      </section>

      <section class="panel" style="margin-top:20px">
        <div class="panel-head"><div><h3>Variantes</h3><div class="panel-sub">Couleurs, photos et quantités</div></div><button class="panel-link" data-action="edit-product">Modifier</button></div>
        <div class="panel-body">
          ${
            variants.length
              ? `<div class="variant-admin-grid">${variants
                  .map(
                    (variant) => `<div class="variant-admin-card">
                      <img src="${esc(
                        variant.img ||
                          'https://ik.imagekit.io/evastouch/IMG_7212.PNG'
                      )}" alt="">
                      <div class="variant-admin-info">
                        <strong>${esc(variant.name)}</strong>
                        <small><span class="dot" style="display:inline-block;width:9px;height:9px;border-radius:50%;background:${esc(
                          variant.colorCode || '#7a2e44'
                        )};vertical-align:middle;margin-right:5px"></span>${stockBadge(
                      variant.stock,
                      threshold
                    )}</small>
                      </div>
                    </div>`
                  )
                  .join('')}</div>`
              : emptyInline('Aucune variante. Ajoutez-en une depuis « Modifier ».')
          }
        </div>
      </section>`;
  }

  let productDraft = [];

  function openProductEditor() {
    const item = product();
    productDraft = (item.variants || []).map((variant) => ({
      id: variant.id,
      name: variant.name || '',
      colorCode: variant.colorCode || '#7a2e44',
      img: variant.img || '',
      stock: variant.stock === null || variant.stock === undefined ? '' : variant.stock,
    }));
    openModal(
      `<div class="modal-head"><h2>Modifier le produit</h2><p>Les changements sont enregistrés dans le dashboard et synchronisés avec le stock Google Sheets.</p></div>
      <form id="productForm" class="modal-body" novalidate>
        <div class="form-grid">
          <div class="field full"><label for="productName">Nom du produit</label><input id="productName" value="${esc(
            item.name || ''
          )}" required maxlength="120"></div>
          <div class="field"><label for="productPrice">Prix (DZD)</label><input id="productPrice" type="number" min="0" step="1" value="${esc(
            item.price || 0
          )}" required></div>
          <div class="field"><label for="productThreshold">Alerte stock (seuil)</label><input id="productThreshold" type="number" min="0" step="1" value="${esc(
            Number(settings().lowStockThreshold) || 5
          )}"></div>
          <div class="field full"><label for="productDescription">Description</label><textarea id="productDescription" rows="3">${esc(
            item.description || ''
          )}</textarea></div>
        </div>

        <div class="form-section">
          <div class="form-section-head"><div><h3>Variantes</h3><p>Nom, couleur, photo et quantité en stock.</p></div><button type="button" class="btn btn-outline btn-sm" data-action="add-variant"><svg class="icon sm"><use href="#a-plus"></use></svg> Ajouter</button></div>
          <div id="variantEditor"></div>
        </div>

        <div class="modal-footer">
          <button type="button" class="btn btn-outline" data-action="close-modal">Annuler</button>
          <button type="submit" class="btn btn-gold">Enregistrer</button>
        </div>
      </form>`,
      true
    );
    renderVariantEditor();
  }

  function renderVariantEditor() {
    const holder = $('#variantEditor');
    if (!holder) return;
    holder.innerHTML = `<div class="variant-editor-list">${productDraft
      .map(
        (variant, index) => `<div class="variant-editor-row" data-variant-index="${index}">
          <img class="variant-editor-thumb" src="${esc(
            variant.img || 'https://ik.imagekit.io/evastouch/IMG_7212.PNG'
          )}" alt="">
          <div class="variant-editor-fields">
            <input data-variant-field="name" value="${esc(
              variant.name
            )}" placeholder="Nom de la variante" aria-label="Nom de la variante">
            <input data-variant-field="img" value="${esc(
              variant.img
            )}" placeholder="URL de la photo (ImageKit)" aria-label="URL de la photo">
          </div>
          <input type="color" data-variant-field="colorCode" value="${esc(
            variant.colorCode || '#7a2e44'
          )}" title="Couleur" aria-label="Couleur">
          <input type="number" min="0" step="1" data-variant-field="stock" value="${esc(
            variant.stock
          )}" placeholder="Stock" title="Stock" aria-label="Stock">
          <button type="button" class="variant-admin-remove" data-action="remove-variant" data-index="${index}" title="Supprimer la variante"><svg class="icon sm"><use href="#a-trash"></use></svg></button>
        </div>`
      )
      .join('')}</div>`;
  }

  function readVariantDrafts() {
    return $$('[data-variant-index]').map((row, index) => {
      const field = (name) => {
        const input = row.querySelector(`[data-variant-field="${name}"]`);
        return input ? input.value : '';
      };
      return {
        id: (productDraft[index] && productDraft[index].id) || '',
        name: field('name'),
        img: field('img'),
        colorCode: field('colorCode'),
        stock: field('stock'),
      };
    });
  }

  /* ------------------------------------------------------------------ */
  /* Stock                                                               */
  /* ------------------------------------------------------------------ */

  function renderStock() {
    const stock = stockState();
    const threshold = Number(settings().lowStockThreshold) || stock.threshold || 5;
    const variants = product().variants || [];
    const byName = {};
    variants.forEach((variant) => (byName[norm(variant.name)] = variant));
    const rows = stock.rows || [];

    $('#adminContent').innerHTML = `
      ${sheetsBanner()}
      <div class="page-greeting">
        <div><h2>Stock &amp; variantes</h2><p>${stock.total} pièces · ${stock.low} alerte${
          stock.low > 1 ? 's' : ''
        } (seuil ${threshold})</p></div>
        <div style="display:flex;gap:10px;flex-wrap:wrap">
          <button class="btn btn-outline btn-sm" data-action="refresh"><svg class="icon sm"><use href="#a-refresh"></use></svg> Synchroniser</button>
          <button class="btn btn-gold btn-sm" data-action="save-stock"><svg class="icon sm"><use href="#a-check"></use></svg> Enregistrer</button>
        </div>
      </div>

      <div class="info-banner">
        <svg class="icon"><use href="#a-layers"></use></svg>
        <div><strong>Source : Google Sheets.</strong> Les quantités modifiées ici sont écrites dans la feuille <em>Stock</em> et immédiatement visibles sur la boutique. Le nom et l’image se gèrent depuis « Produit ».</div>
      </div>

      <section class="panel">
        <div class="panel-head"><div><h3>Quantités par variante</h3><div class="panel-sub">${rows.length} ligne${
          rows.length > 1 ? 's' : ''
        } dans la feuille</div></div></div>
        <div class="panel-body">
          ${
            !stock.synced
              ? `<div class="info-banner error"><svg class="icon"><use href="#a-alert"></use></svg><div>${esc(
                  stock.error || 'Google Sheets indisponible.'
                )}</div></div>`
              : rows.length
              ? `<form id="stockForm"><div class="stock-edit-list">${rows
                  .map((row) => {
                    const variant = byName[norm(row.name)] || {};
                    return `<div class="stock-edit-row" data-stock-name="${esc(
                      row.name
                    )}">
                      <img src="${esc(
                        variant.img ||
                          'https://ik.imagekit.io/evastouch/IMG_7212.PNG'
                      )}" alt="" style="width:38px;height:48px;object-fit:cover;border-radius:8px;border:1px solid var(--line)">
                      <div class="stock-edit-name">${esc(row.name)}<small>${
                      variant.name ? 'Variante du produit' : 'Ligne non associée au produit'
                    }</small></div>
                      ${stockBadge(row.stock, threshold)}
                      <input type="number" min="0" step="1" value="${row.stock}" data-stock-input aria-label="Stock ${esc(
                      row.name
                    )}">
                    </div>`;
                  })
                  .join('')}</div>
                <div style="margin-top:16px"><button type="submit" class="btn btn-gold"><svg class="icon sm"><use href="#a-check"></use></svg> Enregistrer le stock</button></div>
              </form>`
              : emptyInline('Aucune ligne de stock dans la feuille Google Sheets.')
          }
        </div>
      </section>

      ${
        stock.orphanRows && stock.orphanRows.length
          ? `<section class="panel" style="margin-top:20px">
              <div class="panel-head"><div><h3>Lignes non associées</h3><div class="panel-sub">Présentes dans Google Sheets mais absentes des variantes du produit.</div></div></div>
              <div class="panel-body">
                <div class="stock-edit-list">${stock.orphanRows
                  .map(
                    (row) => `<div class="stock-edit-row">
                      <div class="stock-edit-name">${esc(row.name)}<small>Ligne ${row.row}</small></div>
                      <span class="stock-badge">${row.stock}</span>
                      <button class="btn btn-danger btn-sm" data-action="delete-orphan-stock" data-row="${
                        row.row
                      }" data-name="${esc(row.name)}">Supprimer</button>
                    </div>`
                  )
                  .join('')}</div>
              </div>
            </section>`
          : ''
      }`;
  }

  /* ------------------------------------------------------------------ */
  /* Promos                                                              */
  /* ------------------------------------------------------------------ */

  function renderPromos() {
    const list = promos();
    $('#adminContent').innerHTML = `
      <div class="page-greeting">
        <div><h2>Codes promo</h2><p>${list.length} code${
          list.length > 1 ? 's' : ''
        } · ${list.filter((promo) => promo.active).length} actif${
          list.filter((promo) => promo.active).length > 1 ? 's' : ''
        }</p></div>
        <button class="btn btn-gold" data-action="new-promo"><svg class="icon sm"><use href="#a-plus"></use></svg> Nouveau code</button>
      </div>

      <div class="info-banner">
        <svg class="icon"><use href="#a-tag"></use></svg>
        <div><strong>Prêts pour le checkout.</strong> Les codes sont stockés et gérés ici. L’application automatique au panier sera activée lors de la prochaine mise à jour du site.</div>
      </div>

      ${
        list.length
          ? `<section class="panel"><div class="panel-body">
              <div class="promo-list">${list
                .map(
                  (promo) => `<div class="promo-row ${
                    promo.active ? '' : 'disabled'
                  }">
                    <div class="promo-info"><strong>${esc(
                      promo.code
                    )}</strong><small>-${promo.percent}% · créé le ${shortDate(
                    promo.createdAt
                  )}</small></div>
                    <button class="promo-toggle ${
                      promo.active ? 'active' : ''
                    }" data-action="toggle-promo" data-id="${esc(
                    promo.id
                  )}" data-active="${promo.active ? '0' : '1'}" title="${
                    promo.active ? 'Désactiver' : 'Activer'
                  }"><svg class="icon sm"><use href="#${
                    promo.active ? 'a-check' : 'a-close'
                  }"></use></svg></button>
                    <button class="row-btn" data-action="copy" data-copy="${esc(
                      promo.code
                    )}" title="Copier"><svg class="icon"><use href="#a-copy"></use></svg></button>
                    <button class="row-btn" data-action="edit-promo" data-id="${esc(
                      promo.id
                    )}" title="Modifier"><svg class="icon"><use href="#a-edit"></use></svg></button>
                    <button class="row-btn danger" data-action="delete-promo" data-id="${esc(
                      promo.id
                    )}" title="Supprimer"><svg class="icon"><use href="#a-trash"></use></svg></button>
                  </div>`
                )
                .join('')}</div>
            </div></section>`
          : `<div class="panel"><div class="panel-body"><div class="admin-empty">
              <div class="empty-illu"><svg class="icon"><use href="#a-tag"></use></svg></div>
              <h3>Aucun code promo</h3><p>Créez votre premier code de réduction.</p>
              <button class="btn btn-gold" data-action="new-promo">Créer un code</button>
            </div></div></div>`
      }`;
  }

  function openPromoModal(id) {
    const promo = id ? promos().find((entry) => entry.id === id) : null;
    openModal(`
      <div class="modal-head"><h2>${
        promo ? 'Modifier le code' : 'Nouveau code promo'
      }</h2><p>Le code sera utilisable sur le checkout dès son activation.</p></div>
      <form id="promoForm" class="modal-body" data-id="${esc(promo ? promo.id : '')}">
        <div class="form-grid">
          <div class="field"><label for="promoCode">Code</label><input id="promoCode" value="${esc(
            promo ? promo.code : ''
          )}" placeholder="EVA10" required maxlength="40" style="text-transform:uppercase"></div>
          <div class="field"><label for="promoPercent">Remise (%)</label><input id="promoPercent" type="number" min="1" max="100" value="${
            promo ? promo.percent : 10
          }" required></div>
        </div>
        <label class="check-line"><input type="checkbox" id="promoActive" ${
          !promo || promo.active ? 'checked' : ''
        }> Code actif</label>
        <div class="modal-footer">
          <button type="button" class="btn btn-outline" data-action="close-modal">Annuler</button>
          <button type="submit" class="btn btn-gold">${
            promo ? 'Enregistrer' : 'Créer le code'
          }</button>
        </div>
      </form>`);
  }

  /* ------------------------------------------------------------------ */
  /* Réglages                                                            */
  /* ------------------------------------------------------------------ */

  function renderSettings() {
    const s = settings();
    const status = (admin.data && admin.data.status) || {};
    const sheetsStatus = status.sheets || {};
    const yalidineStatus = status.yalidine || {};

    $('#adminContent').innerHTML = `
      <div class="page-greeting">
        <div><h2>Réglages</h2><p>Informations de la boutique, sécurité et sauvegarde.</p></div>
        <button class="btn btn-outline btn-sm" data-action="download-backup"><svg class="icon sm"><use href="#a-download"></use></svg> Sauvegarde</button>
      </div>

      <div class="settings-grid">
        <div>
          <form id="settingsForm" class="form-card">
            <h3>Boutique</h3>
            <p>Ces informations servent au dashboard et aux communications.</p>
            <div class="form-grid">
              <div class="field"><label for="settingBrand">Nom de la marque</label><input id="settingBrand" value="${esc(
                s.brandName || ''
              )}" maxlength="60"></div>
              <div class="field"><label for="settingCurrency">Devise</label><input id="settingCurrency" value="${esc(
                s.currency || 'DZD'
              )}" maxlength="8"></div>
              <div class="field"><label for="settingInstagram">Instagram</label><input id="settingInstagram" value="${esc(
                s.instagram || ''
              )}" maxlength="80" placeholder="_evastouch_"></div>
              <div class="field"><label for="settingTiktok">TikTok</label><input id="settingTiktok" value="${esc(
                s.tiktok || ''
              )}" maxlength="80" placeholder="_evastouch_"></div>
              <div class="field"><label for="settingPhone">Téléphone / WhatsApp</label><input id="settingPhone" value="${esc(
                s.phone || ''
              )}" maxlength="30" placeholder="+213 …"></div>
              <div class="field"><label for="settingEmail">Email</label><input id="settingEmail" type="email" value="${esc(
                s.email || ''
              )}" maxlength="120"></div>
              <div class="field"><label for="settingPrefix">Préfixe des commandes</label><input id="settingPrefix" value="${esc(
                s.orderPrefix || 'ET'
              )}" maxlength="8" placeholder="ET"></div>
              <div class="field"><label for="settingStoreWilaya">Wilaya d’expédition</label><input id="settingStoreWilaya" value="${esc(
                s.storeWilaya || ''
              )}" maxlength="60" placeholder="Alger"></div>
              <div class="field"><label for="settingThreshold">Seuil d’alerte stock</label><input id="settingThreshold" type="number" min="0" max="999" value="${esc(
                Number(s.lowStockThreshold) || 5
              )}"></div>
            </div>
            <button class="btn btn-gold" type="submit">Enregistrer les réglages</button>
          </form>
        </div>

        <div class="settings-side">
          <section class="form-card">
            <h3>Sécurité</h3>
            <p>Changez régulièrement le mot de passe du dashboard.</p>
            <form id="passwordForm">
              <div class="field"><label for="currentPassword">Mot de passe actuel</label><input id="currentPassword" type="password" autocomplete="current-password" required></div>
              <div class="field"><label for="newPassword">Nouveau mot de passe</label><input id="newPassword" type="password" autocomplete="new-password" minlength="6" required></div>
              <div class="field"><label for="confirmPassword">Confirmer</label><input id="confirmPassword" type="password" autocomplete="new-password" minlength="6" required></div>
              <div style="margin-top:14px"><button class="btn btn-dark btn-block" type="submit">Mettre à jour</button></div>
            </form>
          </section>

          <section class="form-card">
            <h3>Connexions</h3>
            <div class="detail-kv"><span>Google Sheets</span><span>${sheetsStatus.configured ? 'Connecté' : 'Non configuré'}</span></div>
            <div class="detail-kv"><span>Yalidine</span><span>${yalidineStatus.configured ? 'Connecté' : 'Non configuré'}</span></div>
            <div class="detail-kv"><span>Base locale</span><span>JSON</span></div>
            <div class="detail-kv"><span>Dernière synchro</span><span>${dateTime(status.serverTime)}</span></div>
            <div class="danger-note" style="margin-top:14px">Sur Render, montez un disque persistant et renseignez <code>DATA_DIR</code> pour conserver réglages, promos et statuts après un redéploiement.</div>
          </section>

          <section class="form-card">
            <h3>Sauvegarde</h3>
            <p>Exportez les réglages, le produit, les promos, les messages et les statuts de commandes au format JSON.</p>
            <div class="backup-row">
              <div><strong>eva-touch-backup.json</strong><span>Hors photos (URLs conservées)</span></div>
              <button class="btn btn-outline btn-sm" data-action="download-backup"><svg class="icon sm"><use href="#a-download"></use></svg> Télécharger</button>
            </div>
          </section>
        </div>
      </div>`;
  }

  /* ------------------------------------------------------------------ */
  /* Actions                                                             */
  /* ------------------------------------------------------------------ */

  function setSection(section) {
    if (!SECTION_META[section]) return;
    admin.section = section;
    closeSidebar();
    render();
    updateChrome();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function openSidebar() {
    $('#sidebar').classList.add('open');
    $('#sidebarOverlay').classList.add('open');
    document.body.style.overflow = 'hidden';
  }
  function closeSidebar() {
    $('#sidebar').classList.remove('open');
    $('#sidebarOverlay').classList.remove('open');
    if (!confirmResolve && !$('#adminModalOverlay').classList.contains('open')) {
      document.body.style.overflow = '';
    }
  }

  function confirmTerminalStatus(status) {
    const isReturn = status === 'retournée';
    return confirmAction({
      title: isReturn
        ? 'Confirmer le retour de cette commande ?'
        : 'Confirmer l’annulation de cette commande ?',
      message: `${
        isReturn ? 'La commande sera marquée comme retournée' : 'La commande sera annulée'
      }. Les articles seront remis en stock et le total encaissé passera à 0 DZD.`,
      danger: true,
      ok: isReturn ? 'Confirmer le retour' : 'Confirmer l’annulation',
    });
  }

  async function saveOrderStatus(row) {
    const select = $('#orderStatusSelect');
    if (!select) return;
    const order = findOrder(row);
    const status = select.value;
    if (order && order.status === status) return;
    if (isTerminalStatus(status)) {
      const ok = await confirmTerminalStatus(status);
      if (!ok) {
        if (order) select.value = order.status;
        return;
      }
    }
    await updateOrder(row, { status });
  }

  async function updateOrder(row, payload) {
    try {
      const result = await api('/admin/orders/' + row, {
        method: 'PUT',
        body: payload,
      });
      if (result.warnings && result.warnings.length) {
        toast(result.warnings.join(' '), 'error');
      } else {
        toast('Commande mise à jour ✓');
        applyOrderUpdate(result.order);
      }
      closeModal();
      await loadData(true);
    } catch (error) {
      toast(error.message, 'error');
    }
  }

  async function deleteOrder(row) {
    const order = findOrder(row);
    const ok = await confirmAction({
      title: 'Supprimer la commande ?',
      message: `${
        order ? order.id : 'Cette commande'
      } sera retirée de Google Sheets et les articles seront remis en stock. Cette action est irréversible.`,
      danger: true,
      ok: 'Supprimer',
    });
    if (!ok) return;
    try {
      const result = await api('/admin/orders/' + row, { method: 'DELETE' });
      if (result.warnings && result.warnings.length) {
        toast(result.warnings.join(' '), 'error');
      } else {
        toast('Commande supprimée ✓');
      }
      closeModal();
      await loadData(true);
    } catch (error) {
      toast(error.message, 'error');
    }
  }

  async function sendToYalidine(row) {
    const order = findOrder(row);
    const ok = await confirmAction({
      title: 'Envoyer vers Yalidine ?',
      message: `Un colis sera créé pour ${
        order ? order.name : 'cette commande'
      }. Le numéro de suivi sera enregistré automatiquement.`,
      ok: 'Créer le colis',
    });
    if (!ok) return;
    const button = $(`[data-action="send-yalidine"][data-row="${row}"]`);
    if (button) {
      button.disabled = true;
      button.innerHTML = 'Envoi…';
    }
    try {
      const result = await api('/admin/orders/' + row + '/yalidine', {
        method: 'POST',
      });
      toast(
        result.already
          ? 'Ce colis existe déjà.'
          : `Colis créé · ${result.tracking}`
      );
      closeModal();
      await loadData(true);
    } catch (error) {
      toast(error.message, 'error');
      if (button) {
        button.disabled = false;
        button.innerHTML =
          '<svg class="icon sm"><use href="#a-truck"></use></svg> Envoyer vers Yalidine';
      }
    }
  }

  async function saveStock() {
    const items = $$('[data-stock-input]').map((input) => {
      const row = input.closest('[data-stock-name]');
      return {
        name: row ? row.dataset.stockName : '',
        stock: Number(input.value) || 0,
      };
    });
    if (!items.length) {
      toast('Aucune quantité à enregistrer.', 'error');
      return;
    }
    try {
      const result = await api('/admin/stock', { method: 'PUT', body: { items } });
      if (result.warnings && result.warnings.length) {
        toast(result.warnings.join(' '), 'error');
      } else {
        toast('Stock enregistré ✓');
      }
      await loadData(true);
    } catch (error) {
      toast(error.message, 'error');
    }
  }

  async function deleteOrphanStock(row, name) {
    const ok = await confirmAction({
      title: 'Supprimer cette ligne de stock ?',
      message: `La ligne « ${name} » sera retirée de Google Sheets. Elle n’est associée à aucune variante du produit.`,
      danger: true,
      ok: 'Supprimer',
    });
    if (!ok) return;
    try {
      await api('/admin/stock/' + row, { method: 'DELETE' });
      toast('Ligne supprimée ✓');
      await loadData(true);
    } catch (error) {
      toast(error.message, 'error');
    }
  }

  async function saveProductForm(form) {
    const variants = readVariantDrafts().map((variant) => ({
      id: variant.id,
      name: String(variant.name || '').trim(),
      img: String(variant.img || '').trim(),
      colorCode: variant.colorCode,
      stock:
        variant.stock === '' || variant.stock === null
          ? null
          : Number(variant.stock),
    }));
    if (!variants.length) {
      toast('Ajoutez au moins une variante.', 'error');
      return;
    }
    try {
      const result = await api('/admin/product', {
        method: 'PUT',
        body: {
          name: $('#productName').value.trim(),
          price: Number($('#productPrice').value) || 0,
          description: $('#productDescription').value.trim(),
          variants,
        },
      });
      if (result.warnings && result.warnings.length) {
        toast(result.warnings.join(' '), 'error');
      } else {
        toast('Produit enregistré ✓');
      }
      // Le seuil d'alerte est un réglage : on l'enregistre aussi.
      await api('/admin/settings', {
        method: 'PUT',
        body: { lowStockThreshold: Number($('#productThreshold').value) || 0 },
      });
      closeModal();
      await loadData(true);
    } catch (error) {
      toast(error.message, 'error');
    }
  }

  async function savePromoForm(form) {
    const id = form.dataset.id;
    const payload = {
      code: $('#promoCode').value.trim().toUpperCase(),
      percent: Number($('#promoPercent').value) || 1,
      active: $('#promoActive').checked,
    };
    try {
      if (id) {
        await api('/admin/promos/' + encodeURIComponent(id), {
          method: 'PUT',
          body: payload,
        });
        toast('Code promo mis à jour ✓');
      } else {
        await api('/admin/promos', { method: 'POST', body: payload });
        toast('Code promo créé ✓');
      }
      closeModal();
      await loadData(true);
    } catch (error) {
      toast(error.message, 'error');
    }
  }

  async function togglePromo(id, active) {
    try {
      await api('/admin/promos/' + encodeURIComponent(id), {
        method: 'PUT',
        body: { active: Boolean(active) },
      });
      toast(active ? 'Code activé ✓' : 'Code désactivé ✓');
      await loadData(true);
    } catch (error) {
      toast(error.message, 'error');
    }
  }

  async function deletePromo(id) {
    const ok = await confirmAction({
      title: 'Supprimer ce code promo ?',
      message: 'Le code ne pourra plus être utilisé. Cette action est irréversible.',
      danger: true,
      ok: 'Supprimer',
    });
    if (!ok) return;
    try {
      await api('/admin/promos/' + encodeURIComponent(id), { method: 'DELETE' });
      toast('Code promo supprimé ✓');
      await loadData(true);
    } catch (error) {
      toast(error.message, 'error');
    }
  }

  async function toggleMessage(id, read) {
    try {
      await api('/admin/messages/' + encodeURIComponent(id) + '/read', {
        method: 'PATCH',
        body: { read: Boolean(read) },
      });
      await loadData(true);
    } catch (error) {
      toast(error.message, 'error');
    }
  }

  async function deleteMessage(id) {
    const ok = await confirmAction({
      title: 'Supprimer ce message ?',
      message: 'Le message sera définitivement supprimé.',
      danger: true,
      ok: 'Supprimer',
    });
    if (!ok) return;
    try {
      await api('/admin/messages/' + encodeURIComponent(id), { method: 'DELETE' });
      toast('Message supprimé ✓');
      await loadData(true);
    } catch (error) {
      toast(error.message, 'error');
    }
  }

  async function markAllRead() {
    const unread = messages().filter((message) => !message.read);
    try {
      await Promise.all(
        unread.map((message) =>
          api('/admin/messages/' + encodeURIComponent(message.id) + '/read', {
            method: 'PATCH',
            body: { read: true },
          })
        )
      );
      toast('Messages marqués comme lus ✓');
      await loadData(true);
    } catch (error) {
      toast(error.message, 'error');
    }
  }

  async function saveSettingsForm() {
    const payload = {
      brandName: $('#settingBrand').value.trim(),
      currency: $('#settingCurrency').value.trim(),
      instagram: $('#settingInstagram').value.trim(),
      tiktok: $('#settingTiktok').value.trim(),
      phone: $('#settingPhone').value.trim(),
      email: $('#settingEmail').value.trim(),
      orderPrefix: $('#settingPrefix').value.trim(),
      storeWilaya: $('#settingStoreWilaya').value.trim(),
      lowStockThreshold: Number($('#settingThreshold').value) || 0,
    };
    try {
      await api('/admin/settings', { method: 'PUT', body: payload });
      toast('Réglages enregistrés ✓');
      await loadData(true);
    } catch (error) {
      toast(error.message, 'error');
    }
  }

  async function savePasswordForm() {
    const current = $('#currentPassword').value;
    const next = $('#newPassword').value;
    const confirm = $('#confirmPassword').value;
    if (next !== confirm) {
      toast('Les deux mots de passe ne correspondent pas.', 'error');
      return;
    }
    try {
      await api('/admin/password', {
        method: 'POST',
        body: { current, next },
      });
      toast('Mot de passe mis à jour ✓');
      $('#passwordForm').reset();
    } catch (error) {
      toast(error.message, 'error');
    }
  }

  async function downloadBackup() {
    try {
      const response = await fetch(API + '/admin/backup', {
        headers: authHeaders(),
      });
      if (!response.ok) throw new Error('Téléchargement impossible.');
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `eva-touch-backup-${new Date()
        .toISOString()
        .slice(0, 10)}.json`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (error) {
      toast(error.message, 'error');
    }
  }

  /* ------------------------------------------------------------------ */
  /* Délégation d'événements                                             */
  /* ------------------------------------------------------------------ */

  document.addEventListener('click', async (event) => {
    const sideLink = event.target.closest('.side-link[data-section]');
    if (sideLink) {
      setSection(sideLink.dataset.section);
      return;
    }

    const target = event.target.closest('[data-action]');
    if (!target) return;
    const action = target.dataset.action;

    if (action === 'section') {
      setSection(target.dataset.section);
      return;
    }
    if (action === 'refresh') {
      await loadData();
      return;
    }
    if (action === 'sync-yalidine') {
      await syncYalidine(true);
      return;
    }
    if (action === 'close-modal') {
      closeModal();
      return;
    }
    if (action === 'order-status') {
      admin.orderStatus = target.dataset.status;
      renderOrders();
      return;
    }
    if (action === 'open-order') {
      openOrderDetail(target.dataset.row);
      return;
    }
    if (action === 'edit-order') {
      openOrderEditor(target.dataset.row);
      return;
    }
    if (action === 'chart-mode') {
      admin.chartMode = ['week', 'year', 'years'].includes(target.dataset.mode)
        ? target.dataset.mode
        : 'week';
      renderDashboard();
      return;
    }
    if (action === 'toggle-order-add') {
      const menu = $('#orderAddMenu');
      if (menu) menu.hidden = !menu.hidden;
      return;
    }
    if (action === 'add-order-item') {
      const menu = $('#orderAddMenu');
      if (menu) menu.hidden = true;
      orderEditItems = readOrderEditItems();
      const fallback =
        (product().variants || []).find((variant) => variant.name)?.name ||
        orderEditItems.find((item) => !item.custom)?.variant ||
        'Articles';
      orderEditItems.push({ variant: fallback, quantity: 1 });
      orderEditItemsDirty = true;
      renderOrderEditItems();
      updateOrderEditTotal();
      return;
    }
    if (action === 'add-custom-item') {
      const menu = $('#orderAddMenu');
      if (menu) menu.hidden = true;
      orderEditItems = readOrderEditItems();
      orderEditItems.push({
        variant: '',
        quantity: 1,
        custom: true,
        price: 0,
      });
      orderEditItemsDirty = true;
      renderOrderEditItems();
      updateOrderEditTotal();
      const rows = $$('[data-edit-item]');
      rows[rows.length - 1]
        ?.querySelector('[data-edit-custom-name]')
        ?.focus();
      return;
    }
    if (action === 'remove-order-item') {
      orderEditItems = readOrderEditItems();
      orderEditItems.splice(Number(target.dataset.index), 1);
      if (!orderEditItems.length) {
        const fallback =
          (product().variants || []).find((variant) => variant.name)?.name ||
          'Articles';
        orderEditItems.push({ variant: fallback, quantity: 1 });
      }
      orderEditItemsDirty = true;
      renderOrderEditItems();
      updateOrderEditTotal();
      return;
    }
    if (action === 'recalc-order-total') {
      const force = $('#editOrderForceTotal');
      if (force) force.checked = false;
      updateOrderEditTotal();
      return;
    }
    if (action === 'copy') {
      await copyValue(target.dataset.copy);
      return;
    }
    if (action === 'send-yalidine') {
      await sendToYalidine(target.dataset.row);
      return;
    }
    if (action === 'delete-order') {
      await deleteOrder(target.dataset.row);
      return;
    }
    if (action === 'save-order-status') {
      await saveOrderStatus(target.dataset.row);
      return;
    }
    if (action === 'save-order-note') {
      const note = $('#orderNote');
      await updateOrder(target.dataset.row, { note: note ? note.value : '' });
      return;
    }
    if (action === 'message-filter') {
      admin.messageFilter = target.dataset.filter;
      renderMessages();
      return;
    }
    if (action === 'toggle-message') {
      await toggleMessage(target.dataset.id, target.dataset.read === '1');
      return;
    }
    if (action === 'delete-message') {
      await deleteMessage(target.dataset.id);
      return;
    }
    if (action === 'mark-all-read') {
      await markAllRead();
      return;
    }
    if (action === 'edit-product') {
      openProductEditor();
      return;
    }
    if (action === 'add-variant') {
      productDraft = readVariantDrafts();
      productDraft.push({
        id: '',
        name: '',
        colorCode: '#7a2e44',
        img: '',
        stock: '',
      });
      renderVariantEditor();
      return;
    }
    if (action === 'remove-variant') {
      productDraft = readVariantDrafts();
      productDraft.splice(Number(target.dataset.index), 1);
      renderVariantEditor();
      return;
    }
    if (action === 'save-stock') {
      await saveStock();
      return;
    }
    if (action === 'delete-orphan-stock') {
      await deleteOrphanStock(target.dataset.row, target.dataset.name);
      return;
    }
    if (action === 'new-promo') {
      openPromoModal();
      return;
    }
    if (action === 'edit-promo') {
      openPromoModal(target.dataset.id);
      return;
    }
    if (action === 'toggle-promo') {
      await togglePromo(target.dataset.id, target.dataset.active === '1');
      return;
    }
    if (action === 'delete-promo') {
      await deletePromo(target.dataset.id);
      return;
    }
    if (action === 'download-backup') {
      await downloadBackup();
    }
  });

  document.addEventListener('click', (event) => {
    const menu = $('#orderAddMenu');
    if (menu && !menu.hidden && !event.target.closest('.order-add-wrap')) {
      menu.hidden = true;
    }
  });

  document.addEventListener('change', async (event) => {
    const statusSelect = event.target.closest('[data-order-status-select]');
    if (statusSelect) {
      await changeOrderStatus(
        statusSelect.dataset.row,
        statusSelect.value,
        statusSelect
      );
      return;
    }
    if (event.target.closest('#orderEditItems')) {
      orderEditItemsDirty = true;
      updateOrderEditTotal();
      return;
    }
    if (event.target.id === 'editOrderType') {
      updateOrderEditDeliveryFields();
      if (event.target.value === 'bureau') {
        const commune = $('#editOrderCommune')?.selectedOptions[0]?.value || '';
        const deskName =
          $('#editOrderDesk')?.selectedOptions[0]?.dataset.name || '';
        loadOrderEditCenters(commune, deskName);
      }
      return;
    }
    if (event.target.id === 'editOrderWilaya') {
      const wilayaId = event.target.value;
      await loadOrderEditCommunes(wilayaId, '');
      const commune = $('#editOrderCommune')?.selectedOptions[0]?.value || '';
      await loadOrderEditCenters(commune, '');
      return;
    }
    if (event.target.id === 'editOrderCommune') {
      await loadOrderEditCenters(event.target.value, '');
      return;
    }
    if (event.target.id === 'editOrderForceTotal' && !event.target.checked) {
      updateOrderEditTotal();
    }
  });

  document.addEventListener('input', (event) => {
    if (!event.target.closest('#orderEditForm')) return;
    if (event.target.closest('#orderEditItems')) {
      orderEditItemsDirty = true;
    }
    if (event.target.id === 'editOrderTotal') {
      const force = $('#editOrderForceTotal');
      if (force) force.checked = true;
    }
    updateOrderEditTotal();
  });

  document.addEventListener('submit', async (event) => {
    const form = event.target;
    if (form.id === 'loginForm') {
      event.preventDefault();
      return;
    }
    if (
      [
        'periodForm',
        'productForm',
        'promoForm',
        'settingsForm',
        'passwordForm',
        'stockForm',
        'orderEditForm',
      ].includes(form.id)
    ) {
      event.preventDefault();
    }

    if (form.id === 'periodForm') {
      const from = $('#customFrom').value;
      const to = $('#customTo').value;
      if (!from || !to || from > to) {
        toast('Choisissez une période valide.', 'error');
        return;
      }
      admin.period = 'custom';
      admin.customFrom = from;
      admin.customTo = to;
      closeModal();
      render();
      updateChrome();
      return;
    }
    if (form.id === 'productForm') {
      await saveProductForm(form);
      return;
    }
    if (form.id === 'promoForm') {
      await savePromoForm(form);
      return;
    }
    if (form.id === 'settingsForm') {
      await saveSettingsForm();
      return;
    }
    if (form.id === 'passwordForm') {
      await savePasswordForm();
      return;
    }
    if (form.id === 'stockForm') {
      await saveStock();
      return;
    }
    if (form.id === 'orderEditForm') {
      await saveOrderEdits(form);
    }
  });

  $('#adminModalOverlay').addEventListener('click', (event) => {
    if (event.target === $('#adminModalOverlay')) closeModal();
  });
  $('#adminConfirmCancel').addEventListener('click', () => resolveConfirm(false));
  $('#adminConfirmOk').addEventListener('click', () => resolveConfirm(true));
  $('#adminConfirmOverlay').addEventListener('click', (event) => {
    if (event.target === $('#adminConfirmOverlay')) resolveConfirm(false);
  });

  window.addEventListener('resize', scheduleFilterTabGliders);
  window.addEventListener('orientationchange', scheduleFilterTabGliders);
  if (document.fonts && document.fonts.ready) {
    document.fonts.ready.then(scheduleFilterTabGliders).catch(() => {});
  }

  document.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape') return;
    if (confirmResolve) resolveConfirm(false);
    else if ($('#adminModalOverlay').classList.contains('open')) closeModal();
    else closeSidebar();
  });

  $('#adminModalClose').addEventListener('click', closeModal);
  $('#openSidebar').addEventListener('click', openSidebar);
  $('#closeSidebar').addEventListener('click', closeSidebar);
  $('#sidebarOverlay').addEventListener('click', closeSidebar);
  $('#refreshBtn').addEventListener('click', () => loadData());

  $('#globalSearch').addEventListener('input', (event) => {
    admin.orderSearch = event.target.value;
    if (admin.section !== 'orders') {
      admin.section = 'orders';
      render();
      updateChrome();
    }
    const input = $('#orderSearchInput');
    if (input && input.value !== admin.orderSearch) input.value = admin.orderSearch;
    filterOrderRows();
  });

  $('#logoutBtn').addEventListener('click', async () => {
    try {
      await api('/admin/logout', { method: 'POST' });
    } catch {
      /* la session est stateless, on efface quand même */
    }
    setLoggedOut();
  });

  $('#togglePassword').addEventListener('click', () => {
    const input = $('#loginPassword');
    input.type = input.type === 'password' ? 'text' : 'password';
  });

  $('#loginForm').addEventListener('submit', async (event) => {
    event.preventDefault();
    const button = $('#loginSubmit');
    const errorBox = $('#loginError');
    errorBox.classList.remove('show');
    button.disabled = true;
    button.textContent = 'Connexion…';
    try {
      const data = await api('/admin/login', {
        method: 'POST',
        body: { password: $('#loginPassword').value },
      });
      admin.token = data.token;
      localStorage.setItem(TOKEN_KEY, data.token);
      setLoggedIn();
      await loadData();
    } catch (error) {
      errorBox.textContent = error.message;
      errorBox.classList.add('show');
    } finally {
      button.disabled = false;
      button.textContent = 'Se connecter';
    }
  });

  /* ------------------------------------------------------------------ */
  /* Démarrage                                                           */
  /* ------------------------------------------------------------------ */

  $('#loginYear').textContent = new Date().getFullYear();

  (async function boot() {
    if (!admin.token) {
      setLoggedOut();
      return;
    }
    try {
      const session = await api('/admin/session');
      if (!session.authenticated) {
        setLoggedOut();
        return;
      }
      setLoggedIn();
      await loadData();
    } catch {
      setLoggedOut();
    }
  })();
})();
