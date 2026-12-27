/*
 * My Ratings for Lampa • 0.1.2
 * Personal scores and a reversible watched filter.
 * No external requests or credentials.
 */
(function (w) {
    'use strict';
    if (w.__personalRatingsLoaded) return;
    var L = w.Lampa;
    if (!L || !L.Listener) return;
    w.__personalRatingsLoaded = true;
    var KEY = 'personal_ratings_nk_v1';
    var state = {version: 1, filterRevision: 3, filter: false, records: []};
    var storageOK = true, started = false, cardButton = null;
    var raw;
    try {
        raw = w.localStorage.getItem(KEY);
        if (raw) {
            var parsed = JSON.parse(raw);
            if (parsed.version !== 1 || !Array.isArray(parsed.records)) throw Error('format');
            state = parsed;
            // Require explicit opt-in again after the compatibility update.
            state.filter = false; state.filterRevision = 3;
        }
    } catch (e) { storageOK = false; }

    function notify(s) {
        if (L.Noty && L.Noty.show) L.Noty.show(s);
    }
    function commit(next) {
        try {
            if (!storageOK) throw Error('storage');
            w.localStorage.setItem(KEY, JSON.stringify(next));
            state = next;
            return true;
        } catch (e) { notify('Не удалось сохранить данные. Изменения не внесены.'); return false; }
    }
    function copy(o) { return Object.assign({}, o); }
    function escape(s) {
        return String(s || '').replace(/[&<>"']/g, function (x) {
            return {'&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'}[x];
        });
    }
    function norm(s) { return String(s || '').trim().toLowerCase().replace(/ё/g, 'е').replace(/\s+/g,' '); }
    function typeOf(c, hint) {
        var t = c.media_type || hint || c.type;
        if (t === 'tv' || t === 'serial' || t === 'series') return 'tv';
        if (t === 'movie' || t === 'film') return 'movie';
        if (t === 'person' || t === 'collection' || t === 'category' || t === 'episode') return null;
        if (c.first_air_date || c.original_name || c.number_of_seasons || c.name && !c.title) return 'tv';
        if (c.title || c.original_title || c.release_date) return 'movie';
        return null;
    }
    function identity(c, source, hint) {
        if (!c || typeof c !== 'object' || c.id == null || !typeOf(c,hint)) return null;
        var type = typeOf(c,hint), title = c.title || c.name || c.original_title || c.original_name;
        if (!title) return null;
        var year = String(c.release_date || c.first_air_date || c.year || '').slice(0,4);
        var src = norm(c.source || source || 'unknown');
        var ids = [type + ':' + src + ':' + c.id];
        var imdb = c.imdb_id || (c.external_ids || {}).imdb_id;
        var tmdb = c.tmdb_id || (c.external_ids || {}).tmdb_id;
        var kp = c.kinopoisk_id || c.kp_id;
        if (imdb) ids.push(type + ':imdb:' + imdb);
        if (tmdb) ids.push(type + ':tmdb:' + tmdb);
        if (kp) ids.push(type + ':kp:' + kp);
        var names = [];
        [c.original_title, c.original_name, c.title, c.name].forEach(function(n) {
            if (n && /^\d{4}$/.test(year)) {
                var a = type + ':' + norm(n) + ':' + year;
                if (names.indexOf(a) < 0) names.push(a);
            }
        });
        return {ids:ids, names:names, title:String(title), type:type, year:year, source:src, id:c.id};
    }
    function overlaps(a,b) { return (a || []).some(function(v){return (b || []).indexOf(v) >= 0;}); }
    function locate(meta) {
        if (!meta) return -1;
        var list = state.records, i;
        for (i=0;i<list.length;i++) if (overlaps(list[i].ids,meta.ids)) return i;
        // Match title/year across catalogues only where the match is unique and no source ID conflicts.
        var candidates = [];
        for (i=0;i<list.length;i++) if (overlaps(list[i].names,meta.names)) {
            var conflict = (list[i].ids || []).some(function(a) {
                return meta.ids.some(function(b){return a.substring(0,a.lastIndexOf(':')) === b.substring(0,b.lastIndexOf(':')) && a !== b;});
            });
            if (!conflict) candidates.push(i);
        }
        return candidates.length === 1 ? candidates[0] : -1;
    }
    function record(meta) { var i = locate(meta); return i >= 0 ? state.records[i] : null; }
    function unique(a,b) { return (a||[]).concat(b||[]).filter(function(x,i,all){return all.indexOf(x)===i;}); }
    function change(meta, changes) {
        var i = locate(meta), old = i >= 0 ? state.records[i] : {};
        var r = Object.assign({}, old, meta, changes, {
            ids:unique(old.ids,meta.ids), names:unique(old.names,meta.names), updated:Date.now()
        });
        var next = copy(state); next.records = state.records.slice();
        if (i >= 0) next.records[i] = r; else next.records.push(r);
        return commit(next);
    }
    function nativeWatched(c) {
        // Only Lampa's explicit "viewed" status, never mere history or started playback.
        try { var s = L.Favorite && L.Favorite.check && L.Favorite.check(c);
            return !!(s && s.viewed === true);
        } catch(e) { return false; }
    }
    function active() {
        try { return L.Controller.enabled().name || 'content'; } catch(e) {return 'content';}
    }
    function back(name) { if (L.Controller && L.Controller.toggle) L.Controller.toggle(name || 'content'); }
    function select(title,items,onSelect,onBack) {
        L.Select.show({title:title,items:items,onSelect:onSelect,onBack:onBack});
    }
    function updateButton(meta) {
        if (!cardButton || !overlaps(cardButton.meta.ids,meta.ids)) return;
        var r = record(meta);
        cardButton.node.find('.personal-rating-label').text(r && r.score ? 'Моя оценка: '+r.score+'/10' : 'Моя оценка');
        cardButton.node.find('.personal-rating-mark').text(r && r.watched ? ' ✓' : '');
        var glyph=cardButton.node.find('.pr-icon-value');
        glyph.text(r&&r.score?String(r.score):'');
        if(glyph.css){glyph.css('fill',r&&r.score?scoreColor(r.score):'currentColor');cardButton.node.find('.pr-icon-star').css('opacity',r&&r.score?0:1);}
    }
    function editLegacy(meta,card,returnTo) {
        var r=record(meta), isWatched = r && typeof r.watched==='boolean' ? r.watched : card && nativeWatched(card);
        var items = [{title:r && r.score ? 'Изменить оценку ('+r.score+'/10)' : 'Поставить оценку', action:'rate'},
            {title:isWatched?'Вернуть в рекомендации':'Отметить просмотренным'+(meta.type==='tv'?' (весь сериал)':''),action:'watch'}];
        if (r && r.score) items.push({title:'Удалить мою оценку',action:'delete'});
        items.push({title:'Все мои оценки',action:'all'});
        select(escape(meta.title),items,function(item){
            if (item.action==='all') { menu(active(),returnTo); } else if (item.action==='rate') {
                var choices=[];
                for(var n=10;n>=1;n--) choices.push({title:n+'/10'+(r && r.score===n?' ✓':''),score:n});
                select('Моя оценка',choices,function(x){
                    var patch={score:x.score};
                    if (meta.type==='movie') patch.watched=true;
                    if(change(meta,patch)) {updateButton(meta); notify('Сохранено: '+x.score+'/10');}
                    returnTo();
                },function(){edit(meta,card,returnTo);});
            } else {
                if (item.action==='watch') {
                    if(change(meta,{watched:!isWatched})) notify(isWatched?'Возвращено в рекомендации':'Отмечено просмотренным');
                } else if (item.action==='delete') {
                    if(change(meta,{score:null})) notify('Оценка удалена');
                }
                updateButton(meta); returnTo();
            }
        },returnTo);
    }
    var scoreLabels=['','Ужасно','Очень плохо','Плохо','Слабовато','Средне','Неплохо','Хорошо','Очень хорошо','Отлично','Шедевр'];
    function scoreColor(n) {
        return n<=3 ? '#f27775' : n<=5 ? '#e4a86d' : n<=7 ? '#f0d26f' : '#78d6a5';
    }
    function edit(meta,card,returnTo) {
        var $=w.jQuery||w.$;
        if(!L.Modal || typeof L.Modal.open!=='function' || typeof L.Modal.close!=='function') {
            return editLegacy(meta,card,returnTo);
        }
        var r=record(meta), stored=r&&r.score, watched=r&&typeof r.watched==='boolean'?r.watched:card&&nativeWatched(card);
        var finished=false, previous=active();
        try {
            var html=$('<div class="pr-dialog"></div>');
            html.append($('<style>').text(
                '.pr-dialog{padding:.35em .3em .6em;color:#fff;box-sizing:border-box}'+
                '.pr-dialog .pr-summary{display:flex;align-items:center;gap:1em;padding:.6em 0 1.15em}'+
                '.pr-dialog .pr-large{font-size:3.3em;font-weight:750;line-height:1;min-width:2.1em;color:#f0d26f}'+
                '.pr-dialog .pr-large small{font-size:.36em;color:#b1b5be;font-weight:400}'+
                '.pr-dialog .pr-caption{font-size:1.12em;font-weight:650;line-height:1.25}'+
                '.pr-dialog .pr-sub{font-size:.76em;opacity:.65;margin-top:.4em;line-height:1.3}'+
                '.pr-dialog .pr-grid{display:flex;flex-wrap:wrap;margin:-.24em;justify-content:center}'+
                '.pr-dialog .pr-cell{width:calc(20% - .48em);margin:.24em;box-sizing:border-box;border:2px solid rgba(255,255,255,.1);border-radius:.65em;background:rgba(255,255,255,.065);text-align:center;padding:.65em .1em;line-height:1.12;font-size:1.4em;font-weight:700;position:relative}'+
                '.pr-dialog .pr-cell.pr-saved{border-color:var(--pr-color);background:rgba(255,255,255,.13)}'+
                '.pr-dialog .pr-cell.focus{background:var(--pr-color)!important;color:#161c20!important;border-color:#fff!important;box-shadow:0 0 0 .11em #fff}'+
                '.pr-dialog .pr-actions{display:flex;flex-wrap:wrap;gap:.45em;margin-top:1.15em}'+
                '.pr-dialog .pr-action{flex:1 1 43%;padding:.68em .7em;border:2px solid rgba(255,255,255,.13);background:rgba(255,255,255,.06);border-radius:.6em;font-size:.8em;line-height:1.25;box-sizing:border-box}'+
                '.pr-dialog .pr-action.focus{background:#f5f4ed!important;color:#191b20!important;border-color:#fff!important}'+
                '.pr-dialog .pr-help{opacity:.55;font-size:.68em;margin-top:.9em;text-align:center}'
            ));
            var summary=$('<div class="pr-summary"><div class="pr-large"><span class="pr-value">—</span><small>/10</small></div><div><div class="pr-caption"></div><div class="pr-sub"></div></div></div>');
            html.append(summary);
            function preview(n){
                summary.find('.pr-value').text(n||'—');
                summary.find('.pr-large').css('color',n?scoreColor(n):'#aeb4be');
                summary.find('.pr-caption').text(n?scoreLabels[n]:'Как тебе '+(meta.type==='tv'?'сериал?':'фильм?'));
                summary.find('.pr-sub').text(stored?'Твоя оценка: '+stored+'/10':'Оценка пока не поставлена');
            }
            preview(stored);
            var grid=$('<div class="pr-grid"></div>'), initial=null;
            html.append(grid);
            function closeTo(fn) {
                if(finished) return;
                finished=true; L.Modal.close(); fn();
            }
            function save(n) {
                if(finished) return;
                var patch={score:n};
                if(meta.type==='movie') patch.watched=true;
                if(change(meta,patch)) {updateButton(meta);notify('Моя оценка: '+n+'/10');closeTo(returnTo);}
            }
            for(var k=1;k<=10;k++) (function(n){
                var cell=$('<div class="selector pr-cell"></div>').text(n).css('--pr-color',scoreColor(n)).css('color',scoreColor(n));
                if(n===stored) cell.addClass('pr-saved');
                if(n===(stored||7)) initial=cell;
                cell.on('hover:focus',function(){preview(n);});
                cell.on('hover:enter click',function(){save(n);});
                grid.append(cell);
            })(k);
            var actions=$('<div class="pr-actions"></div>');
            html.append(actions);
            function action(label,fn){
                var btn=$('<div class="selector pr-action"></div>').text(label);
                btn.on('hover:enter click',function(){if(!finished) fn();});
                actions.append(btn);
            }
            action(watched?'✓ Просмотрено · снять отметку':(meta.type==='tv'?'✓ Отметить весь сериал просмотренным':'✓ Отметить просмотренным'),function(){
                if(change(meta,{watched:!watched})) {updateButton(meta);closeTo(returnTo);}
            });
            if(stored) action('Удалить оценку',function(){if(change(meta,{score:null})){updateButton(meta);closeTo(returnTo);}});
            action('Все мои оценки',function(){closeTo(function(){menu(previous,returnTo);});});
            html.append($('<div class="pr-help"></div>').text('Выбери число стрелками и нажми OK'));
            L.Modal.open({title:escape(meta.title),html:html,size:'medium',align:'center',select:initial&&initial[0],onBack:function(){closeTo(returnTo);}});
        } catch(err) {
            if(finished) return;
            try {L.Modal.close();}catch(e){}
            return editLegacy(meta,card,returnTo);
        }
    }
    function list(kind,sort,onBack) {
        var records=state.records.filter(function(r){return kind==='watched'?r.watched===true:typeof r.score==='number';});
        records.sort(function(a,b){return sort==='score' ? (b.score||0)-(a.score||0) || b.updated-a.updated : b.updated-a.updated;});
        var items=records.map(function(r){return {title:escape(r.title)+(r.year?' ('+escape(r.year)+')':'')+' — '+(r.score?r.score+'/10':'✓'),record:r};});
        if(!items.length)items.push({title:'Пока пусто',empty:true});
        select(kind==='watched'?'Просмотренные':'Мои оценки',items,function(item){
            if(item.empty) return onBack();
            edit(item.record,null,function(){list(kind,sort,onBack);});
        },onBack);
    }
    function menu(previous, returnTo) {
        var items=[
            {title:'Оценённые — '+state.records.filter(function(r){return typeof r.score==='number';}).length,action:'recent'},
            {title:'Мой топ — по оценке',action:'top'},
            {title:'Просмотренные — '+state.records.filter(function(r){return r.watched===true;}).length,action:'watched'},
            {title:'Скрытие просмотренного — временно отключено',action:'disabled'},
            {title:'Скопировать резервную копию',action:'export'}
        ];
        select('Мои оценки · 0.1.2',items,function(item){
            if(item.action==='disabled') {
                notify('Фильтр отключён для проверки совместимости с SURS');
                menu(previous,returnTo);
            } else if(item.action==='export'){
                var serialized=JSON.stringify(state);
                if(w.navigator && w.navigator.clipboard && w.navigator.clipboard.writeText){
                    w.navigator.clipboard.writeText(serialized).then(function(){notify('Копия сохранена в буфер');},function(){notify('Буфер обмена недоступен на этом устройстве');});
                } else notify('Буфер обмена недоступен на этом устройстве');
                menu(previous,returnTo);
            } else list(item.action==='watched'?'watched':'rated',item.action==='top'?'score':'recent',function(){menu(previous,returnTo);});
        },function(){if(returnTo) returnTo(); else back(previous);});
    }
    var icon='<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path class="pr-icon-star" d="m12 3 2.8 5.7 6.2.9-4.5 4.4 1.1 6.2-5.6-2.9-5.6 2.9 1.1-6.2L3 9.6l6.2-.9z"/><text class="pr-icon-value" x="12" y="16.5" text-anchor="middle" font-size="15" font-weight="700" stroke="none"></text></svg>';
    function start() {
        if(started) return;
        var $ = w.jQuery || w.$;
        if(!$ || !L.Select) return;
        started=true;
        function guarded(fn) {
            try { fn(); } catch(err) {
                if(w.console && w.console.warn) w.console.warn('[Мои оценки 0.1.2]',err);
            }
        }
        // One extension must never abort Lampa's own listener dispatch.
        guarded(function(){
            L.Listener.follow('full',function(e){
                if(!e || e.type!=='complite') return;
                guarded(function(){
                    var data=e.data || {}, obj=e.object || {}, activity=obj.activity;
                    var c=data.movie || data.card || obj.movie;
                    if(!c && L.Activity && L.Activity.active) {
                        var activeCard=L.Activity.active();
                        c=activeCard && (activeCard.card || activeCard.movie);
                    }
                    if(!c) return;
                    var source=c.source || obj.source;
                    if(!source && L.Storage && L.Storage.field) {
                        try { source=L.Storage.field('source'); } catch(err) {}
                    }
                    var meta=identity(c,source);
                    if(!meta) return;
                    var root=activity && activity.render ? $(activity.render()) : $(e.render || []);
                    if(!root.length) return;
                    if(root.find('.personal-rating-button').length) return;
                    var target=root.find('.full-start-new__buttons, .full-start__buttons').first();
                    if(!target.length) target=root.find('.view--torrent, .view--online, .full-start__button').first().parent();
                    if(!target.length) return;
                    var node=$('<div class="full-start__button selector personal-rating-button">'+icon+'<span class="personal-rating-label"></span><span class="personal-rating-mark"></span></div>');
                    cardButton={meta:meta,node:node}; updateButton(meta);
                    node.on('hover:enter',function(){var previous=active();edit(meta,c,function(){back(previous);});});
                    target.append(node);
                });
            });
        });
    }
    if(w.appready) start(); else L.Listener.follow('app',function(e){if(e.type==='ready') start();});
})(window);
