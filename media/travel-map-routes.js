(function () {
  'use strict';
  var assetBase = document.currentScript.src;
  window.initTravelRoutes = function (chart, byId, compact, routePlaceLabels, updateFootprints, colors) {
    var toggle = document.getElementById('fpRoutesToggle');
    var panel = document.getElementById('fpRoutesPanel');
    var state = document.getElementById('fpRouteState');
    var list = document.getElementById('fpRouteList');
    var years = document.getElementById('fpRouteYear');
    var retry = document.getElementById('fpRetry');
    var filters = panel.querySelectorAll('[data-route-type]');
    var records = [], loaded = false, pending = false, kind = 'all', selected = -1;
    var curves = new Map();
    function spreadRoutes() {
      var groups = new Map();
      records.forEach(function (r) {
        var key = [r.from, r.to].sort().join('|');
        if (!groups.has(key)) groups.set(key, []);
        groups.get(key).push(r);
      });
      groups.forEach(function (group) {
        group.forEach(function (r, index) {
          // Reverse journeys need the opposite sign to keep each physical arc distinct.
          var curve = group.length === 1 ? (r.type === 'rail' ? 0 : .17)
            : (index - (group.length - 1) / 2) * .22 * (r.from < r.to ? 1 : -1);
          curves.set(r, curve);
        });
      });
    }
    var cities = new Map();
    byId.forEach(function (city) {
      var name = city.short;
      // Ambiguous city names must be resolved in the source instead of silently choosing one.
      cities.set(name, cities.has(name) ? null : city);
    });
    function escape(value) {
      return String(value || '').replace(/[&<>"']/g, function (c) {
        return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
      });
    }
    function validDate(r) {
      if (typeof r.date !== 'string') return false;
      if (/^\d{4}$/.test(r.date)) return true;
      return /^\d{4}-\d{2}-\d{2}$/.test(r.date) && Number.isFinite(Date.parse(r.date)) &&
        new Date(r.date).toISOString().slice(0, 10) === r.date;
    }
    function validate(rows) {
      if (!Array.isArray(rows)) throw new Error('线路格式错误');
      rows.forEach(function (r) {
        if (!r || !['rail', 'flight'].includes(r.type) || !validDate(r) ||
          !['completed', 'planned'].includes(r.status) ||
          !cities.get(r.from) || !cities.get(r.to) || r.from === r.to) throw new Error('线路数据无效');
      });
      return rows.slice().sort(function (a, b) {
        var year = b.date.slice(0, 4).localeCompare(a.date.slice(0, 4));
        return year || a.date.length - b.date.length || b.date.localeCompare(a.date) ||
          (a.departure || '').localeCompare(b.departure || '');
      });
    }
    var schedules = [], scheduleTimer;
    function scheduleFor(r) {
      var clock = /^([01]\d|2[0-3]):[0-5]\d$/;
      var days = r.arrivalDayOffset ?? 0;
      if (r.status !== 'planned' || r.date.length !== 10 ||
        !clock.test(r.departure) || !clock.test(r.arrival) || !Number.isInteger(days) || days < 0) return;
      // Ticket times use Beijing time regardless of the visitor's time zone.
      var start = Date.parse(r.date + 'T' + r.departure + ':00+08:00');
      var end = Date.parse(r.date + 'T' + r.arrival + ':00+08:00') + days * 86400000;
      if (end > start) return { trip: r, start: start, end: end };
    }
    function statusLabel(r) {
      return r.status === 'planned' ? ' · 计划' : r.status === 'underway' ? ' · 途中' : '';
    }
    function refreshSchedule() {
      clearTimeout(scheduleTimer);
      var now = Date.now(), next = Infinity, changed = false, arrivalsChanged = !loaded;
      schedules.forEach(function (s) {
        var status = now < s.start ? 'planned' : now < s.end ? 'underway' : 'completed';
        if (now < s.end) next = Math.min(next, now < s.start ? s.start : s.end);
        if (s.trip.status === status) return;
        if (s.trip.status === 'completed' || status === 'completed') arrivalsChanged = true;
        s.trip.status = status;
        changed = true;
      });
      // Bound long delays to stay within the browser's timer limit.
      if (next < Infinity) scheduleTimer = setTimeout(refreshSchedule, Math.min(next - now, 86400000));
      if (arrivalsChanged) updateFootprints(records);
      if (!loaded || !changed || panel.hidden) return;
      // Keep the focused row, scroll position and map view across a time change.
      list.querySelectorAll('.fp-route-status').forEach(function (label, i) {
        label.textContent = statusLabel(rows[i]);
      });
      drawRoutes();
    }
    function resumeSchedule() {
      if (loaded && schedules.length && !document.hidden) refreshSchedule();
    }
    function times(r, wrap) {
      if (!r.departure || !r.arrival) return '';
      var range = escape(r.departure) + ' → ' + escape(r.arrival);
      if (wrap) range = '<span class="fp-time-range">' + range + '</span>';
      if (!r.arrivalDayOffset) return range;
      return range + (r.arrivalDayOffset === 1 ? '（次日）' : '（' + escape(r.arrivalDayOffset) + ' 天后）');
    }
    function stops(r) {
      var from = r.fromStation || r.fromAirport, to = r.toStation || r.toAirport;
      return from && to && (from !== r.from || to !== r.to) ? escape(from) + ' → ' + escape(to) : '';
    }
    function updateYears() {
      years.innerHTML = '<option value="all">所有年份</option>' + Array.from(new Set(records.map(function (r) { return r.date.slice(0, 4); })))
        .sort().reverse().map(function (y) { return '<option value="' + y + '">' + y + '</option>'; }).join('');
    }
    var rows = [], previousView;
    function render() {
      if (!loaded) return;
      selected = -1;
      rows = panel.hidden ? [] : records.filter(function (r) {
        return (kind === 'all' || kind === r.type) && (years.value === 'all' || r.date.startsWith(years.value));
      });
      document.getElementById('fpRouteCount').textContent = rows.length + ' 段旅程';
      state.textContent = rows.length ? '' : '暂无行程';
      list.scrollTop = 0;
      list.innerHTML = rows.map(function (r, index) {
        var mode = r.type === 'rail' ? '火车' : '飞机';
        var clock = times(r, true);
        var detail = escape(r.number);
        if (detail && clock) detail += '<span class="fp-time-separator"> · </span>';
        detail += clock;
        var places = stops(r);
        return '<li><button data-route-index="' + index + '" aria-pressed="' + (selected === index) + '">' +
          '<span class="fp-route-meta"><time>' + r.date + '</time><span><i class="fp-route-key ' + r.type +
          '"></i>' + mode + '<span class="fp-route-status">' + statusLabel(r) + '</span></span></span>' +
          '<span class="fp-route-main"><span class="fp-route-pair">' + escape(r.from) + ' <span class="fp-route-arrow">→</span> ' + escape(r.to) + '</span>' +
          (detail ? '<span class="fp-route-times">' + detail + '</span>' : '') +
          (places ? '<span class="fp-route-places">' + places + '</span>' : '') + '</span></button></li>';
      }).join('');
      drawRoutes(previousView);
      previousView = null;
    }
    function drawRoutes(view) {
      var selectedTrip = rows[selected];
      var labelSeries = routePlaceLabels(selectedTrip ? [cities.get(selectedTrip.from), cities.get(selectedTrip.to)] : []);
      var series = ['rail', 'flight'].map(function (type) {
        return {
          id: 'routes-' + type, type: 'lines', coordinateSystem: 'geo', geoIndex: 0, z: 4,
          symbol: ['none', 'arrow'], symbolSize: 5,
          tooltip: { formatter: function (p) {
            var r = p.data.trip;
            var places = stops(r);
            return escape(r.date) + '<br>' + escape(r.from) + ' → ' + escape(r.to) + '<br>' +
              (r.type === 'rail' ? '火车' : '飞机') + (r.number ? ' · ' + escape(r.number) : '') + statusLabel(r) +
              (times(r) ? '<br>' + times(r) : '') + (places ? '<br>' + places : '');
          } },
          lineStyle: { color: colors[type], width: 1.2, curveness: type === 'rail' ? 0 : .17 },
          emphasis: { lineStyle: { width: 2.5 } },
          data: rows.map(function (r, index) { return { trip: r, index: index }; }).filter(function (item) {
            return item.trip.type === type;
          }).map(function (item) {
            var r = item.trip;
            return { coords: [cities.get(r.from).cp, cities.get(r.to).cp], trip: r, routeIndex: item.index,
              lineStyle: { color: colors[type], curveness: curves.get(r), type: r.status === 'planned' ? 'dashed' : 'solid',
                opacity: selected < 0 ? .68 : selected === item.index ? 1 : .12, width: selected === item.index ? 2.5 : 1.25 } };
          })
        };
      }).concat(labelSeries);
      chart.setOption(view ? { geo: view, series: series } : { series: series });
    }
    function selectRoute(index, fit) {
      selected = selected === index ? -1 : index;
      var previous = list.querySelector('[aria-pressed="true"]');
      if (previous) previous.setAttribute('aria-pressed', 'false');
      if (selected >= 0) {
        var active = list.querySelector('[data-route-index="' + selected + '"]');
        active.setAttribute('aria-pressed', 'true');
        active.scrollIntoView({ block: 'nearest' });
      }
      var trip = rows[selected], view;
      if (!trip) {
        view = previousView;
        previousView = null;
      } else if (fit) {
        var system = chart.getModel().getComponent('geo').coordinateSystem;
        if (!previousView) previousView = { center: system.getCenter().slice(), zoom: system.getZoom() };
        var geo = { geoIndex: 0 };
        var from = chart.convertToPixel(geo, cities.get(trip.from).cp);
        var to = chart.convertToPixel(geo, cities.get(trip.to).cp);
        var dx = Math.abs(from[0] - to[0]), dy = Math.abs(from[1] - to[1]);
        // Leave room for the arc, as well as the controls along the map edges.
        var curve = Math.abs(curves.get(trip));
        var scale = Math.min((chart.getWidth() - (compact.matches ? 72 : 140)) / (dx + dy * curve),
          Math.max(48, chart.getHeight() - (compact.matches ? 156 : 200)) / (dy + dx * curve));
        var zoom = system.getZoom() * scale;
        var center = chart.convertFromPixel(geo, [(from[0] + to[0]) / 2, (from[1] + to[1]) / 2]);
        view = { center: center, zoom: Math.max(1, Math.min(16, zoom)) };
      }
      drawRoutes(view);
    }
    function closeRoutes() {
      panel.hidden = true; toggle.setAttribute('aria-expanded', 'false'); render(); toggle.focus();
    }
    function openRoutes(moveFocus) {
      panel.hidden = false;
      toggle.setAttribute('aria-expanded', 'true');
      if (moveFocus) document.getElementById('fpRoutesClose').focus({ preventScroll: true });
      if (loaded) render();
      else loadRoutes();
    }
    async function loadRoutes() {
      if (pending) return;
      if (document.activeElement === retry) document.getElementById('fpRoutesClose').focus({ preventScroll: true });
      retry.hidden = true;
      years.disabled = true;
      filters.forEach(function (button) { button.disabled = true; });
      pending = true; state.textContent = '正在加载线路';
      try {
        var response = await fetch(new URL('travel-routes.json', assetBase), { cache: 'no-cache' });
        if (!response.ok) throw new Error('线路下载失败');
        records = validate(await response.json());
        spreadRoutes();
        updateYears();
        schedules = records.map(scheduleFor).filter(Boolean);
        refreshSchedule();
        loaded = true;
        years.disabled = false;
        filters.forEach(function (button) { button.disabled = false; });
        if (!panel.hidden) render();
      } catch (e) {
        state.textContent = '线路加载失败';
        retry.hidden = false;
      } finally { pending = false; }
    }
    document.addEventListener('visibilitychange', resumeSchedule);
    window.addEventListener('pageshow', resumeSchedule);
    retry.addEventListener('click', loadRoutes);
    toggle.addEventListener('click', function () { if (panel.hidden) openRoutes(true); else closeRoutes(); });
    document.getElementById('fpRoutesClose').addEventListener('click', closeRoutes);
    filters.forEach(function (button) {
      button.addEventListener('click', function () {
        if (kind === button.dataset.routeType) return;
        kind = button.dataset.routeType;
        filters.forEach(function (item) { item.setAttribute('aria-pressed', String(item === button)); });
        render();
      });
    });
    years.addEventListener('change', render);
    list.addEventListener('click', function (event) {
      var button = event.target.closest('[data-route-index]');
      if (button) selectRoute(Number(button.dataset.routeIndex), true);
    });
    chart.on('click', function (p) {
      if (p.data && Number.isInteger(p.data.routeIndex)) selectRoute(p.data.routeIndex, false);
    });
    document.addEventListener('keydown', function (event) {
      if (event.key === 'Escape' && !panel.hidden && !document.querySelector('.project-menu:popover-open')) closeRoutes();
    });
    if (compact.matches) loadRoutes();
    else openRoutes(false);
    return function clearRoute() {
      if (selected < 0) return;
      previousView = null;
      selectRoute(selected, false);
    };
  };
})();
