(function () {
  'use strict';
  var assetBase = document.currentScript.src;
  var map = document.getElementById('chinaMap');
  var selection = document.getElementById('fpSelection');
  var cityPicker = document.getElementById('fpCities');
  var status = document.getElementById('fpStatus');
  var chips = Array.from(document.querySelectorAll('#fpChips [data-ad]'));
  var visited = new Set(chips.map(function (li) { return li.dataset.ad; }));
  var byId = new Map();
  var style = getComputedStyle(document.querySelector('.fp'));
  var colors = {};
  ['on', 'once', 'frequent', 'off', 'off-hi', 'line', 'province', 'focus', 'rail', 'flight'].forEach(function (name) {
    colors[name] = style.getPropertyValue('--fp-' + name).trim();
  });
  function fail(error) {
    status.hidden = false;
    status.textContent = '地图加载失败，请刷新重试';
    console.error(error);
  }
  function loadFullMaps() {
    return Promise.all(['china-cities.json?v=merged-1', 'china-provinces.json?v=merged-1'].map(function (url) {
      return fetch(new URL(url, assetBase)).then(function (response) {
        if (!response.ok) throw new Error('Map download failed');
        return response.json();
      });
    })).then(function (files) { return { cities: files[0], provinces: files[1] }; });
  }
  function mainMap(json, provinces) {
    var mainland = [];
    json.features.forEach(function (feature) {
      var id = feature.properties.adcode;
      if (id === '460300' || id === 'islands') return;
      mainland.push({
        type: 'Feature', properties: { name: id, cp: feature.properties.cp }, geometry: feature.geometry
      });
    });
    provinces.features.forEach(function (f) {
      if (!f.properties.name) return;
      var polygons = f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates;
      // Province outlines share the city's draw group, so zoom never relayouts their vertices.
      polygons = polygons.filter(function (polygon) {
        return !polygon[0].some(function (point) { return point[1] < 17; });
      });
      mainland.push({ type: 'Feature', properties: { name: 'province-' + f.properties.name },
        geometry: { type: 'MultiPolygon', coordinates: polygons } });
    });
    return { type: 'FeatureCollection', features: mainland };
  }
  function boot(overview) {
    overview.cities.features.forEach(function (feature) {
      var p = feature.properties;
      if (p.adcode === 'islands') return;
      var name = p.adcode === '710000' ? '台湾' : p.name;
      byId.set(p.adcode, { name: name, short: name.replace(/市$/, ''), cp: p.cp });
    });
    if (Array.from(visited).some(function (id) { return !byId.has(id); })) throw new Error('Missing published city');
    var mainland = mainMap(overview.cities, overview.provinces);
    echarts.registerMap('travel-cities', mainland);
    var compact = matchMedia('(max-width:600px), (max-width:1024px) and (pointer:coarse), (max-height:520px) and (pointer:coarse)');
    // Size the canvas for the initial desktop sidebar before painting the map.
    document.getElementById('fpRoutesPanel').hidden = compact.matches;
    // At fractional pixel ratios, clipping a hover redraw can leave a seam across neighboring cities.
    var chart = echarts.init(map);
    var surface = chart.getZr().painter.getViewportRoot();
    surface.style.transformOrigin = '0 0';
    var reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
    function stopZoomAnim() {
      if (surface.getAnimations) surface.getAnimations().forEach(function (a) { a.cancel(); });
    }
    var preview = null, repaintTimer, wheelFrame = 0;
    var placeName = document.createElement('div');
    placeName.className = 'fp-place-name';
    placeName.hidden = true;
    map.appendChild(placeName);
    var mousePoint = null, hoverFrame = 0;
    var mouseDragged = false;
    var dragPoint = null;
    map.addEventListener('mousedown', function (event) {
      if (event.button !== 0) return;
      mouseDragged = false;
      dragPoint = [event.clientX, event.clientY];
    }, { capture: true });
    function endDrag() {
      if (!dragPoint) return;
      dragPoint = null;
      commitPreview();
    }
    window.addEventListener('mouseup', endDrag, { capture: true });
    window.addEventListener('blur', endDrag);
    var hovered = null;
    var maxArrivals = 0;
    function cityCaption(city) {
      return city.arrivals ? city.name + ' · 抵达 ' + city.arrivals + ' 次' : city.name;
    }
    function hover(id) {
      if (hovered === id) return;
      if (hovered) chart.dispatchAction({ type: 'downplay', geoIndex: 0, name: hovered });
      hovered = id;
      if (hovered) chart.dispatchAction({ type: 'highlight', geoIndex: 0, name: hovered });
    }
    function mapScale(rect) {
      return map.clientWidth > 0 ? rect.width / map.clientWidth : 1;
    }
    function updatePlaceName() {
      if (!mousePoint) { hover(null); placeName.hidden = true; return; }
      var rect = map.getBoundingClientRect();
      var scale = mapScale(rect);
      var x = (mousePoint[0] - rect.left) / scale, y = (mousePoint[1] - rect.top) / scale;
      var pixel = preview ? [(x - preview.x) / preview.scale, (y - preview.y) / preview.scale] : [x, y];
      var point = chart.convertFromPixel({ geoIndex: 0 }, pixel);
      var region = chart.getModel().getComponent('geo').coordinateSystem.getRegionByCoord(point);
      var city = region && byId.get(region.name);
      hover(city ? region.name : null);
      placeName.hidden = !city;
      if (!city) return;
      var caption = cityCaption(city);
      if (placeName.textContent !== caption) placeName.textContent = caption;
      var px = Math.max(8, Math.min(x + 14, map.clientWidth - placeName.offsetWidth - 8));
      var py = Math.max(8, Math.min(y - placeName.offsetHeight - 10, map.clientHeight - placeName.offsetHeight - 8));
      placeName.style.transform = 'translate3d(' + px + 'px,' + py + 'px,0)';
    }
    window.addEventListener('mousemove', function (event) {
      var onMap = map.contains(event.target);
      if (!dragPoint && !onMap) return;
      mousePoint = onMap ? [event.clientX, event.clientY] : null;
      if (dragPoint && !(event.buttons & 1)) endDrag();
      if (dragPoint) {
        var scale = mapScale(map.getBoundingClientRect());
        var dx = (event.clientX - dragPoint[0]) / scale, dy = (event.clientY - dragPoint[1]) / scale;
        dragPoint = [event.clientX, event.clientY];
        if (dx || dy) {
          mouseDragged = true;
          previewRoam(dx, dy, 1, 0, 0);
        }
      } else if (!hoverFrame) {
        hoverFrame = requestAnimationFrame(function () {
          hoverFrame = 0;
          updatePlaceName();
        });
      }
    }, { capture: true });
    map.addEventListener('mouseleave', function () { mousePoint = null; updatePlaceName(); });
    function cityColor(count) {
      if (!count) return colors.on;
      var fraction = Math.log(count) / Math.log(Math.max(2, maxArrivals));
      return echarts.color.lerp(fraction, [colors.once, colors.frequent]);
    }
    function data(features) {
      return features.map(function (f) {
        var id = f.properties.name;
        var on = visited.has(id);
        var province = id.indexOf('province-') === 0;
        var count = on ? byId.get(id).arrivals || 0 : 0;
        var fill = on ? cityColor(count) : colors.off;
        return {
          name: id, value: count,
          silent: province,
          label: { show: false, color: on ? '#fff' : '#244942', fontSize: 13,
            textBorderColor: on ? colors.frequent : '#fff', textBorderWidth: 2 },
          itemStyle: {
            areaColor: province ? 'transparent' : fill,
            borderColor: province ? colors.province : on ? fill : colors.line,
            borderWidth: province ? 1.1 : .6,
            shadowBlur: 0
          },
          emphasis: { itemStyle: { areaColor: on ? fill : colors['off-hi'],
            borderColor: on ? colors.frequent : province ? colors.province : colors.focus,
            borderWidth: province ? 1.1 : 1.5, shadowBlur: 0 } }
        };
      });
    }
    var geo = {
      map: 'travel-cities', roam: false, selectedMode: false, layoutCenter: ['50%', '50%'],
      layoutSize: compact.matches ? '96%' : '90%', boundingCoords: overview.bounds,
      scaleLimit: { min: 1, max: 16 }, label: { show: false },
      emphasis: { disabled: true, label: { show: false } }, regions: data(mainland.features)
    };
    var footprints = Array.from(visited, function (id) { return byId.get(id); });
    var cityCount = footprints.length + ' 座城市';
    document.getElementById('fpCityCount').textContent = cityCount;
    cityPicker.add(new Option(cityCount, ''));
    visited.forEach(function (id) {
      var city = byId.get(id);
      cityPicker.add(new Option(city.short, id));
    });
    cityPicker.hidden = !footprints.length;
    chips.forEach(function (li) {
      var city = byId.get(li.dataset.ad);
      var button = document.createElement('button');
      button.type = 'button';
      button.textContent = li.textContent;
      button.setAttribute('aria-pressed', 'false');
      button.addEventListener('click', function () {
        if (selectedCity === city) resetView();
        else focus(city);
      });
      li.replaceChildren(button);
    });
    document.getElementById('fpChips').hidden = !chips.length;
    var routePlaces = [], selectedCity = null, labels = [];
    var placeFont = 'TravelMapNames, sans-serif';
    var canvasFont = placeFont;
    // Use a different font key until the webfont is ready so cached canvas measurements stay valid.
    if (document.fonts && !document.fonts.check('13px TravelMapNames')) {
      canvasFont = 'system-ui, sans-serif';
      document.fonts.load('13px TravelMapNames').then(function (faces) {
        if (!faces.length) return;
        canvasFont = placeFont;
        if (labels.length) rebuildLabels();
      }, function () { /* Keep the system font if the download fails. */ });
    }
    function labelSeries() {
      var places = new Set(selectedCity ? [selectedCity] : []);
      (routePlaces.length ? routePlaces : footprints).forEach(function (city) { places.add(city); });
      labels = Array.from(places);
      return {
        id: 'city-names', type: 'scatter', coordinateSystem: 'geo', geoIndex: 0, z: 8,
        silent: true, symbolSize: 4, animation: false,
        itemStyle: { color: colors.frequent, opacity: 1, borderColor: '#fff', borderWidth: 1 },
        label: { show: true, formatter: '{b}', position: 'top', distance: 2,
          fontFamily: canvasFont, fontSize: compact.matches ? 13 : 14, fontWeight: 400,
          color: '#234843', textBorderColor: '#fff', textBorderWidth: 3 },
        labelLayout: { hideOverlap: true },
        data: labels.map(function (city) {
          return { name: city.short, value: city.cp, label: { show: city !== selectedCity },
            symbolSize: city === selectedCity || routePlaces.length ? 7 : 5 };
        })
      };
    }
    function rebuildLabels() {
      chart.setOption({ series: [labelSeries()] });
    }
    function cityAtLabel(x, y) {
      var series = chart.getModel().getSeriesByType('scatter')[0];
      var data = series.getData();
      return labels.find(function (city, index) {
        var symbol = data.getItemGraphicEl(index);
        var text = symbol && symbol.getSymbolPath().getTextContent();
        if (!text || text.ignore) return false;
        var bounds = text.getBoundingRect().clone();
        bounds.applyTransform(text.getComputedTransform());
        return bounds.contain(x, y);
      });
    }
    function positionSelection() {
      if (!selectedCity) return;
      var point = chart.convertToPixel({ geoIndex: 0 }, selectedCity.cp);
      if (preview) point = [point[0] * preview.scale + preview.x, point[1] * preview.scale + preview.y];
      var width = map.clientWidth, height = map.clientHeight;
      selection.hidden = point[0] < 0 || point[0] > width || point[1] < 0 || point[1] > height;
      if (selection.hidden) return;
      var sx = Math.max(8, Math.min(point[0] - selection.offsetWidth / 2, width - selection.offsetWidth - 8));
      var sy = Math.max(4, point[1] - selection.offsetHeight - 9);
      selection.style.transform = 'translate3d(' + sx + 'px,' + sy + 'px,0)';
    }
    function selectCity(city) {
      selectedCity = city || null;
      cityPicker.selectedIndex = footprints.indexOf(selectedCity) + 1;
      chips.forEach(function (li) {
        li.firstElementChild.setAttribute('aria-pressed', String(byId.get(li.dataset.ad) === selectedCity));
      });
      selection.textContent = city ? cityCaption(city) : '';
      selection.hidden = !city;
    }
    chart.setOption({ animation: false, geo: geo, series: [labelSeries()] });
    var nationalCenter = chart.getModel().getComponent('geo').coordinateSystem.getCenter().slice();
    var detailLoaded = false, detailPending = false, detailTimer, retryAfter = 0;
    function updateResolution() {
      var model = chart.getModel().getComponent('geo');
      var close = model.coordinateSystem.getZoom() >= 4;
      if (close && !detailLoaded) {
        if (detailPending || Date.now() < retryAfter) return;
        detailPending = true;
        loadFullMaps().then(function (files) {
          echarts.registerMap('travel-detail', mainMap(files.cities, files.provinces));
          detailLoaded = true;
          scheduleResolution();
        }).catch(function () { retryAfter = Date.now() + 5000; })
          .finally(function () { detailPending = false; });
        return;
      }
      var name = close ? 'travel-detail' : 'travel-cities';
      if (model.get('map') === name) return;
      hover(null);
      chart.setOption({ geo: { map: name, center: model.coordinateSystem.getCenter(), zoom: model.coordinateSystem.getZoom() } });
      updatePlaceName();
    }
    function scheduleResolution() {
      clearTimeout(detailTimer);
      if (preview || !overview.bounds) return;
      var model = chart.getModel().getComponent('geo');
      if ((model.coordinateSystem.getZoom() >= 4) !== (model.get('map') === 'travel-detail')) {
        // Wait for the gesture to settle before replacing region paths.
        detailTimer = setTimeout(updateResolution, 180);
      }
    }
    chart.on('rendered', positionSelection);
    chart.on('rendered', scheduleResolution);
    var clearRoute = window.initTravelRoutes(chart, byId, compact, function (places) {
      routePlaces = places;
      if (places.length) selectCity(null);
      return labelSeries();
    }, function (records) {
      var arrivals = new Map();
      records.forEach(function (r) {
        if (r.status === 'completed') arrivals.set(r.to, (arrivals.get(r.to) || 0) + 1);
      });
      maxArrivals = 0;
      footprints.forEach(function (city) {
        city.arrivals = arrivals.get(city.short) || 0;
        maxArrivals = Math.max(maxArrivals, city.arrivals);
      });
      chips.forEach(function (li) {
        var city = byId.get(li.dataset.ad);
        li.style.setProperty('--city-color', cityColor(city.arrivals));
        li.firstElementChild.setAttribute('aria-label', cityCaption(city));
      });
      if (selectedCity) selectCity(selectedCity);
      chart.setOption({ geo: { regions: data(mainland.features) } });
      updatePlaceName();
    }, colors);
    function focus(city) {
      if (!city) return;
      commitPreview();
      clearRoute();
      selectCity(city);
      mousePoint = null;
      updatePlaceName();
      chart.setOption({ geo: { center: city.cp }, series: [labelSeries()] });
      positionSelection();
    }
    map.addEventListener('click', function (event) {
      if (mouseDragged) return;
      var rect = map.getBoundingClientRect();
      var scale = mapScale(rect);
      var x = (event.clientX - rect.left) / scale, y = (event.clientY - rect.top) / scale;
      var point = chart.convertFromPixel({ geoIndex: 0 }, [x, y]);
      var region = chart.getModel().getComponent('geo').coordinateSystem.getRegionByCoord(point);
      var city = cityAtLabel(x, y) || (region && byId.get(region.name));
      if (city) focus(city);
    });
    function roam(view) {
      chart.dispatchAction(Object.assign({ type: 'geoRoam', componentType: 'geo', geoIndex: 0 }, view));
      // The pinned ECharts geo view needs its draw group transformed explicitly.
      // Reuse paths rather than rebuilding every city with setOption on each zoom.
      var model = chart.getModel().getComponent('geo');
      var transform = model.coordinateSystem.getRoamTransform();
      chart.getViewOfComponentModel(model)._mapDraw.group.attr({
        x: transform[4], y: transform[5], scaleX: transform[0], scaleY: transform[3]
      });
      updatePlaceName();
    }
    // Pan and zoom the already painted canvas between vector redraws.
    // Commit periodically to bring offscreen regions into view and restore sharp labels.
    function previewRoam(dx, dy, factor, x, y, wheel) {
      stopZoomAnim();
      if (!preview) {
        var zoom = chart.getModel().getComponent('geo').coordinateSystem.getZoom();
        preview = { x: 0, y: 0, scale: 1, zoom: zoom };
        surface.style.willChange = 'transform';
        clearTimeout(detailTimer);
      }
      var p = preview;
      p.originX = x;
      p.originY = y;
      var scale = Math.max(1, Math.min(16, p.zoom * p.scale * factor)) / p.zoom;
      var ratio = scale / p.scale;
      p.x = x + (p.x + dx - x) * ratio;
      p.y = y + (p.y + dy - y) * ratio;
      p.scale = scale;
      surface.style.transform = 'translate3d(' + p.x + 'px,' + p.y + 'px,0) scale(' + scale + ')';
      positionSelection();
      // A wheel zoom leaves the region under its anchor unchanged.
      if (!wheel) updatePlaceName();
      var w = chart.getWidth(), h = chart.getHeight();
      var exposed = Math.max(p.x, p.y, w - (p.x + scale * w), h - (p.y + scale * h));
      clearTimeout(repaintTimer);
      if (scale > (wheel ? 2.5 : 1.7) || scale < .7 || exposed > 48) commitPreview();
      else repaintTimer = setTimeout(commitPreview, wheel ? 180 : 120);
    }
    function commitPreview() {
      if (!preview) return;
      var p = preview;
      preview = null;
      clearTimeout(repaintTimer);
      if (p.scale !== 1) {
        roam({ zoom: p.scale, originX: p.originX, originY: p.originY });
        p.x -= (1 - p.scale) * p.originX;
        p.y -= (1 - p.scale) * p.originY;
      }
      if (Math.abs(p.x) + Math.abs(p.y) > 1e-7) roam({ dx: p.x, dy: p.y });
      chart.getZr().flush();
      surface.style.transform = '';
      surface.style.willChange = '';
      positionSelection();
      scheduleResolution();
    }
    function zoomAtCenter(factor) {
      commitPreview();
      stopZoomAnim();
      var geoModel = chart.getModel().getComponent('geo');
      var beforeZoom = geoModel.coordinateSystem.getZoom();
      var cx = map.clientWidth / 2, cy = map.clientHeight / 2;
      roam({ zoom: factor, originX: cx, originY: cy });
      var afterZoom = geoModel.coordinateSystem.getZoom();
      var ratio = beforeZoom / afterZoom;
      if (!reducedMotion.matches && surface.animate && Math.abs(ratio - 1) > 0.005) {
        var ox = cx * (1 - ratio), oy = cy * (1 - ratio);
        surface.animate([
          { transform: 'translate3d(' + ox + 'px,' + oy + 'px,0) scale(' + ratio + ')' },
          { transform: 'none' }
        ], { duration: 200, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' });
      }
      scheduleResolution();
    }
    document.getElementById('fpZoomIn').addEventListener('click', function () { zoomAtCenter(1.6); });
    document.getElementById('fpZoomOut').addEventListener('click', function () { zoomAtCenter(1 / 1.6); });
    function resetView() {
      commitPreview();
      clearRoute();
      selectCity(null);
      chart.setOption({ geo: { center: nationalCenter, zoom: 1 }, series: [labelSeries()] });
    }
    document.getElementById('fpReset').addEventListener('click', resetView);
    cityPicker.addEventListener('change', function () {
      if (cityPicker.value) focus(byId.get(cityPicker.value));
      else resetView();
    });
    compact.addEventListener('change', function () {
      chart.setOption({ geo: { layoutSize: compact.matches ? '96%' : '90%' }, series: [labelSeries()] });
    });
    var wheelFactor = 1, wheelX = 0, wheelY = 0;
    function flushWheel() {
      if (!wheelFrame) return;
      cancelAnimationFrame(wheelFrame);
      previewRoam(0, 0, wheelFactor, wheelX, wheelY, true);
      wheelFactor = 1;
      wheelFrame = 0;
    }
    map.addEventListener('wheel', function (event) {
      event.preventDefault(); event.stopImmediatePropagation();
      var delta = event.deltaY * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? map.clientHeight : 1);
      var factor = Math.exp(-Math.max(-120, Math.min(120, delta)) * .002);
      var rect = map.getBoundingClientRect();
      var scale = mapScale(rect);
      var x = (event.clientX - rect.left) / scale, y = (event.clientY - rect.top) / scale;
      if (x !== wheelX || y !== wheelY) flushWheel();
      if (!mousePoint || mousePoint[0] !== event.clientX || mousePoint[1] !== event.clientY) {
        mousePoint = [event.clientX, event.clientY];
        updatePlaceName();
      }
      wheelX = x; wheelY = y; wheelFactor *= factor;
      if (!wheelFrame) wheelFrame = requestAnimationFrame(flushWheel);
    }, { capture: true, passive: false });
    function finishWheel() {
      flushWheel();
      commitPreview();
    }
    document.addEventListener('pointerdown', finishWheel, { capture: true });
    document.addEventListener('keydown', finishWheel, { capture: true });
    // One finger pans the map; two fingers pinch to zoom.
    var touch = null, tap = null;
    function gesture(touches) {
      var a = touches[0], b = touches[1];
      return { count: touches.length, x: b ? (a.clientX + b.clientX) / 2 : a.clientX,
        y: b ? (a.clientY + b.clientY) / 2 : a.clientY,
        distance: b ? Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY) : 0 };
    }
    ['touchstart', 'touchmove', 'touchend', 'touchcancel'].forEach(function (type) {
      map.addEventListener(type, function (event) {
        event.preventDefault(); event.stopImmediatePropagation();
        mousePoint = null; updatePlaceName();
        var next = event.touches.length ? gesture(event.touches) : null;
        if (type === 'touchstart') tap = !touch && next && next.count === 1
          ? { x: next.x, y: next.y, time: Date.now() } : null;
        if (type === 'touchcancel' || next && (next.count !== 1 || tap && Math.hypot(next.x - tap.x, next.y - tap.y) > 8)) tap = null;
        if (type === 'touchmove' && touch && next && touch.count === next.count) {
          var rect = map.getBoundingClientRect();
          var scale = mapScale(rect);
          var dx = (next.x - touch.x) / scale, dy = (next.y - touch.y) / scale;
          var factor = next.count === 2 && touch.distance > 0 ? next.distance / touch.distance : 1;
          if (dx || dy || factor !== 1) previewRoam(dx, dy, factor, (next.x - rect.left) / scale, (next.y - rect.top) / scale);
        }
        if (!next || type === 'touchstart') commitPreview();
        if (type === 'touchend' && !next && tap && Date.now() - tap.time < 500) {
          var rect = map.getBoundingClientRect();
          var scale = mapScale(rect);
          var tx = (touch.x - rect.left) / scale, ty = (touch.y - rect.top) / scale;
          var point = chart.convertFromPixel({ geoIndex: 0 }, [tx, ty]);
          var region = chart.getModel().getComponent('geo').coordinateSystem.getRegionByCoord(point);
          var city = cityAtLabel(tx, ty) || (region && byId.get(region.name));
          if (city) focus(city);
          else if (selectedCity) {
            selectCity(null);
            rebuildLabels();
          }
        }
        if (!next) tap = null;
        touch = next;
      }, { capture: true, passive: false });
    });
    status.hidden = true;
    var observer = new ResizeObserver(function () {
      if (chart.getWidth() !== map.clientWidth || chart.getHeight() !== map.clientHeight) {
        commitPreview();
        chart.resize();
      }
      updatePlaceName();
    });
    observer.observe(map);
  }
  Promise.resolve(window.travelOverview || loadFullMaps()).then(boot).catch(fail);
})();
