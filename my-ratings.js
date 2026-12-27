/*
 * My Ratings for Lampa • 0.1.1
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
    var state = {version: 1, filterRevision: 2, filter: false, records: []};
    var storageOK = true, started = false, cardButton = null;
    var raw;
    try {
        raw = w.localStorage.getItem(KEY);
        if (raw) {
            var parsed = JSON.parse(raw);
            if (parsed.version !== 1 || !Array.isArray(parsed.records)) throw Error('format');
            state = parsed;
            // Require explicit opt-in again after the compatibility update.
            if (state.filterRevision !== 2) { state.filter = false; state.filterRevision = 2; }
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
    function hidden(c,source,hint) {
        var m = identity(c,source,hint);
        if (!m) return false;
        var r = record(m);
        if (r && typeof r.watched === 'boolean') return r.watched;
        return nativeWatched(c);
    }
    function protectedRow(row) {
        var tag = [row.title,row.url,row.id,row.type,row.method,row.component].join(' ').toLowerCase();
        return /continue|history|favorite|bookmark|watchlist|personal|viewed|surs_(bookmarks|history|main|select)|избран|история|продолж|досмотр|смотр(ю|ели)|просмотренн|заклад|мои оценки|мой список|буду смотреть/.test(tag);
    }
    function filterRows(data, source) {
        if (!state.filter || !storageOK || !data) return data;
        if (Array.isArray(data)) return data.map(function(row){return filterRows(row,source);});
        if (typeof data !== 'object' || !Array.isArray(data.results) || !data.title || protectedRow(data)) return data;
        var rs = data.results.filter(function(c){return !hidden(c,c && c.source || data.source || source,data.media_type);});
        if (rs.length === data.results.length) return data;
        var cloned = copy(data); cloned.results = rs; return cloned;
    }
    function wrapCallback(cb, source) {
        return function() {
            var args = Array.prototype.slice.call(arguments);
            try { args[0] = filterRows(args[0],source); } catch(e) { /* fail open */ }
            return cb.apply(this,args);
        };
    }
    var mainOriginal = null, mainWrapper = null;
    function syncMainFilter() {
        if (!L.Api || typeof L.Api.main !== 'function') return;
        if (!state.filter || !storageOK) {
            // Never replace another plugin's function. If it wraps ours,
            // ours becomes a transparent pass-through.
            if (mainWrapper && L.Api.main === mainWrapper) L.Api.main = mainOriginal;
            return;
        }
        if (L.Api.main === mainWrapper) return;
        if (mainWrapper && L.Api.main === mainOriginal) { L.Api.main = mainWrapper; return; }
        if (mainWrapper) {
            // Another plugin may have captured the previous wrapper.
            // Avoid stacking wrappers; let it keep the original chain.
            return;
        }
        var original = L.Api.main;
        mainOriginal = original;
        mainWrapper = function(params,done) {
            if (!state.filter || !storageOK || typeof done !== 'function')
                return original.apply(this,arguments);
            var args = Array.prototype.slice.call(arguments), src = params && params.source;
            args[1] = wrapCallback(done,src);
            // Preserve the returned loader itself, including its identity,
            // properties and calling convention. Only initial rows are filtered.
            return original.apply(this,args);
        };
        L.Api.main = mainWrapper;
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
    }
    function edit(meta,card,returnTo) {
        var r=record(meta), isWatched = r && typeof r.watched==='boolean' ? r.watched : card && nativeWatched(card);
        var items = [{title:r && r.score ? 'Изменить оценку ('+r.score+'/10)' : 'Поставить оценку', action:'rate'},
            {title:isWatched?'Вернуть в рекомендации':'Отметить просмотренным'+(meta.type==='tv'?' (весь сериал)':''),action:'watch'}];
        if (r && r.score) items.push({title:'Удалить мою оценку',action:'delete'});
        select(escape(meta.title),items,function(item){
            if (item.action==='rate') {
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
    function menu(previous) {
        var items=[
            {title:'Оценённые — '+state.records.filter(function(r){return typeof r.score==='number';}).length,action:'recent'},
            {title:'Мой топ — по оценке',action:'top'},
            {title:'Просмотренные — '+state.records.filter(function(r){return r.watched===true;}).length,action:'watched'},
            {title:'Скрывать просмотренное: '+(state.filter?'Да':'Нет'),action:'toggle'},
            {title:'Скопировать резервную копию',action:'export'}
        ];
        select('Мои оценки · 0.1.1',items,function(item){
            if(item.action==='toggle') {
                var next=copy(state); next.filter=!state.filter;
                if(commit(next)) { syncMainFilter(); notify('Обнови главную страницу для применения фильтра'); }
                menu(previous);
            } else if(item.action==='export'){
                var serialized=JSON.stringify(state);
                if(w.navigator && w.navigator.clipboard && w.navigator.clipboard.writeText){
                    w.navigator.clipboard.writeText(serialized).then(function(){notify('Копия сохранена в буфер');},function(){notify('Буфер обмена недоступен на этом устройстве');});
                } else notify('Буфер обмена недоступен на этом устройстве');
                menu(previous);
            } else list(item.action==='watched'?'watched':'rated',item.action==='top'?'score':'recent',function(){menu(previous);});
        },function(){back(previous);});
    }
    var icon='<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="m12 3 2.8 5.7 6.2.9-4.5 4.4 1.1 6.2-5.6-2.9-5.6 2.9 1.1-6.2L3 9.6l6.2-.9z"/></svg>';
    function start() {
        if(started) return;
        var $ = w.jQuery || w.$;
        if(!$ || !L.Select) return;
        started=true;
        function guarded(fn) {
            try { fn(); } catch(err) {
                if(w.console && w.console.warn) w.console.warn('[Мои оценки 0.1.1]',err);
            }
        }
        // One extension must never abort Lampa's own listener dispatch.
        guarded(function(){syncMainFilter();});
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
        guarded(function(){
            if(L.Menu && typeof L.Menu.addButton==='function') L.Menu.addButton(icon,'Мои оценки',function(){menu(active());});
        });
        guarded(function(){
            if(!L.SettingsApi || !L.SettingsApi.addParam || !L.SettingsApi.addComponent) return;
            L.SettingsApi.addComponent({component:'personal_ratings_nk',name:'Мои оценки',icon:icon});
            L.SettingsApi.addParam({
                component:'personal_ratings_nk',
                param:{name:'personal_ratings_open',type:'button'},
                field:{name:'Открыть мои оценки',description:'Версия 0.1.1'},
                onRender:function(item){item.on('hover:enter',function(){menu(active());});}
            });
        });
    }
    if(w.appready) start(); else L.Listener.follow('app',function(e){if(e.type==='ready') start();});
})(window);
