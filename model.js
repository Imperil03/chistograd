(function (root, factory) {
  const model = factory();
  if (typeof module === 'object' && module.exports) module.exports = model;
  else root.ReportModel = model;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';
  const MONTHS = ['Январь','Февраль','Март','Апрель','Май','Июнь','Июль','Август','Сентябрь','Октябрь','Ноябрь','Декабрь'];
  const STATUS = {planned:'Запланировано',in_progress:'В работе',done:'Выполнено',moved:'Перенесено'};
  const own = (object, key) => Object.prototype.hasOwnProperty.call(object, key);
  const object = item => item && typeof item === 'object' && !Array.isArray(item);
  const monthLabel = (month, year = true) => `${MONTHS[Number(month.slice(5)) - 1]}${year ? ' ' + month.slice(0,4) : ''}`;
  const previousMonth = month => {
    const [year, number] = month.split('-').map(Number);
    return number === 1 ? `${year - 1}-12` : `${year}-${String(number - 1).padStart(2,'0')}`;
  };
  const monthRange = (start, end) => {
    const result = [];
    for (let cursor = start; cursor <= end && result.length < 120;) {
      result.push(cursor);
      const [year, month] = cursor.split('-').map(Number);
      cursor = month === 12 ? `${year + 1}-01` : `${year}-${String(month + 1).padStart(2,'0')}`;
    }
    return result;
  };
  function safeHref(value) {
    if (typeof value !== 'string') return null;
    if (/^evidence\/[a-zA-Z0-9][a-zA-Z0-9._/-]*$/.test(value) && !value.split('/').includes('..')) return value;
    try {
      const url = new URL(value);
      if (url.protocol === 'https:' && !url.username && !url.password) return url.href;
    } catch (_) { /* Invalid links are rendered as text. */ }
    return null;
  }
  function defaultMonth(data) {
    const published = data.reports.filter(r => r.published && r.month >= data.project.periodStart && r.month <= data.project.periodEnd);
    return published.map(r => r.month).sort().at(-1) || data.project.periodStart;
  }
  const getReport = (data, month) => data.reports.find(r => r.month === month) || null;
  function trafficComparison(data, month) {
    const report = getReport(data, month);
    const current = report?.published ? report.traffic : null;
    const prior = getReport(data, previousMonth(month));
    const before = prior?.published || prior?.baseline ? prior.traffic : null;
    const comparable = !!(current && before && current.complete && before.complete &&
      current.sourceKey === before.sourceKey && current.filterKey === before.filterKey);
    return {current, before: comparable ? before : null, comparable,
      difference: comparable ? current.visits - before.visits : null,
      percent: comparable && before.visits !== 0 ? (current.visits - before.visits) / before.visits * 100 : null};
  }
  function trafficHistory(data, month) {
    const report = getReport(data, month);
    const current = report?.published ? report.traffic : null;
    return monthRange(data.project.baselineMonth || data.project.periodStart, month).map(key => {
      const r = getReport(data, key);
      const t = r?.published || r?.baseline ? r.traffic : null;
      const same = t && current && t.sourceKey === current.sourceKey && t.filterKey === current.filterKey;
      return {month:key, visits:same && t.complete ? t.visits : null};
    });
  }
  const oneDay = 86400000;
  function calendarDay(value) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value || '')) return NaN;
    const time=Date.parse(value+'T00:00:00Z');
    return Number.isFinite(time) && new Date(time).toISOString().slice(0,10)===value ? time/oneDay : NaN;
  }
  const visitCount = value => Number.isSafeInteger(value) && value>=0;
  function adjustedPeriod(period,excluded) {
    const omitted=excluded.filter(day=>day.date>=period.start && day.date<=period.end)
      .reduce((sum,day)=>sum+day.visits,0);
    return {...period,visits:period.visits-omitted,omitted};
  }
  function validTrafficAdjustment(traffic) {
    const {title,text,weeks,excluded}=traffic.adjustment || {};
    const {earlierMonths,before}=traffic.daily || {};
    if (![title,text].every(s=>typeof s==='string' && s.trim()) || !earlierMonths?.length || !before?.length
      || !Array.isArray(weeks) || !weeks.length || !Array.isArray(excluded) || !excluded.length) return false;
    if (!weeks.every((week,i)=>object(week) && visitCount(week.visits) && calendarDay(week.end)-calendarDay(week.start)===6
      && (!i || calendarDay(week.start)===calendarDay(weeks[i-1].end)+1))) return false;
    if (!excluded.every((day,i)=>object(day) && Number.isFinite(calendarDay(day.date)) && visitCount(day.visits)
      && day.date>=weeks[0].start && day.date<=weeks.at(-1).end && day.date<before[0].date
      && (!i || day.date>excluded[i-1].date))) return false;
    return [...weeks,...earlierMonths].every(period=>adjustedPeriod(period,excluded).visits>=0);
  }
  function validDailyTraffic(traffic,month) {
    const {before,after,earlierMonths=[]}=traffic.daily || {};
    const fullSeries=(days,period)=>Array.isArray(days) && days.length>0 && days.every((day,i)=>
      object(day) && visitCount(day.visits) && day.date===period+'-'+String(i+1).padStart(2,'0') && Number.isFinite(calendarDay(day.date)));
    if (!fullSeries(before,previousMonth(month)) || !fullSeries(after,month) || before.length!==after.length
      || after.reduce((sum,day)=>sum+day.visits,0)!==traffic.visits || !Array.isArray(earlierMonths)) return false;
    let expected=previousMonth(month);
    for (const period of [...earlierMonths].reverse()) {
      expected=previousMonth(expected);
      if (!object(period) || !visitCount(period.visits) || period.start!==expected+'-01'
        || period.end!==expected+after.at(-1).date.slice(7) || !Number.isFinite(calendarDay(period.end))) return false;
    }
    return true;
  }

  function dailyTrafficView(traffic) {
    if (!traffic?.daily) return null;
    const {before,after,earlierMonths=[]}=traffic.daily;
    const adjustment=traffic.adjustment;
    const adjusted=period=>adjustment ? adjustedPeriod(period,adjustment.excluded) : period;
    const period=days=>({start:days[0].date,end:days.at(-1).date,visits:days.reduce((sum,row)=>sum+row.visits,0)});
    const prior=period(before), current=period(after);
    const difference=current.visits-prior.visits;
    let visits=0, priorVisits=0;
    const points=after.map((day,index)=>{
      visits+=day.visits;
      priorVisits+=before[index].visits;
      return {start:current.start,end:day.date,visits,priorVisits,priorStart:prior.start,priorEnd:before[index].date,estimate:null};
    });
    return {before:prior, period:current, visits:current.visits, sourceLabel:traffic.sourceLabel, difference,
      months:earlierMonths.length ? [...earlierMonths.map(adjusted),prior,current] : null,
      adjustment:adjustment ? {title:adjustment.title,text:adjustment.text,weeks:adjustment.weeks.map(adjusted)} : null,
      percent:prior.visits ? difference/prior.visits*100 : null, points, cumulative:true, forecast:[], monthEstimate:null};
  }
  function validateWeeklyTraffic(weekly, month) {
    if (!object(weekly)) return ['не заполнены данные недельного трафика'];
    const {period,before,weeks,forecast=[]}=weekly;
    const start=calendarDay(period?.start), end=calendarDay(period?.end);
    const errors=[];
    if (weekly.showChart!==undefined && typeof weekly.showChart!=='boolean') errors.push('неверная настройка отображения графика трафика');
    if (!(start<=end) || period.start.slice(0,7)!==month || period.end.slice(0,7)!==month) errors.push('неверный период фактических визитов');
    if (before && (!visitCount(before.visits) || calendarDay(before.end)-calendarDay(before.start)!==end-start || calendarDay(before.end)>=start)) errors.push('сравнение трафика должно охватывать столько же календарных дней');
    if (!Array.isArray(weeks) || !weeks.length) return [...errors,'нет недельных срезов'];
    if (!weeks.every((week,index)=>object(week) && visitCount(week.visits) &&
      calendarDay(week.end)-calendarDay(week.start)===6 && (!index || calendarDay(week.start)===calendarDay(weeks[index-1]?.end)+1))) errors.push('недели должны идти подряд по семь дней');
    if (!Array.isArray(forecast) || forecast.length>6 || !forecast.every((day,index)=>object(day) && visitCount(day.visits) && calendarDay(day.date)===end+index+1 && day.date.slice(0,7)===month)) {
      errors.push('прогноз должен продолжать факт без пропусков');
    } else if (calendarDay(weeks.at(-1)?.end)!==end+forecast.length) {
      errors.push('последний недельный срез не совпадает с окончанием ряда');
    }
    return errors;
  }
  function weeklyTrafficView(traffic) {
    const weekly=traffic?.weekly;
    if (!weekly?.weeks?.length) return null;
    const forecast=weekly.forecast || [];
    const estimate=forecast.reduce((sum,item)=>sum+item.visits,0);
    const visits=traffic.visits;
    return {
      ...weekly, forecast, visits, sourceLabel:traffic.sourceLabel,
      difference:weekly.before ? visits-weekly.before.visits : null,
      percent:weekly.before?.visits ? (visits-weekly.before.visits)/weekly.before.visits*100 : null,
      monthEstimate:forecast.length ? visits+estimate : null,
      points:weekly.weeks.map((week,index)=>({...week,estimate:index===weekly.weeks.length-1 && forecast.length ? week.visits+estimate : null})),
    };
  }
  function rankChange(before, after, comparable = true, isNew = false) {
    if (!comparable || after === undefined) return {kind:'no_data', amount:null};
    if (isNew || before === undefined) return {kind:'new', amount:null};
    if (before === null && after === null) return {kind:'same', amount:0};
    if (before === null) return {kind:'appeared', amount:null};
    if (after === null) return {kind:'lost', amount:null};
    return {kind:before > after ? 'up' : before < after ? 'down' : 'same', amount:Math.abs(before - after)};
  }
  function rankingsView(rankings) {
    if (!rankings?.after) return null;
    const {before, after} = rankings;
    const metaMatch = !!before && before.region === after.region && before.device === after.device;
    const beforeMap = new Map((before?.rows || []).map(row => [row.id,row]));
    const afterMap = new Map(after.rows.map(row => [row.id,row]));
    const ids = [...new Set([...afterMap.keys(), ...beforeMap.keys()])];
    const rows = ids.map(id => {
      const old = beforeMap.get(id), current = afterMap.get(id), display = current || old;
      const row = {id, query:display.query, direction:display.direction, audience:display.audience, isNew:!!before && !old, removed:!current};
      for (const engine of ['yandex','google']) {
        row[engine] = {before:old?.[engine],after:current?.[engine],
          change:rankChange(old?.[engine],current?.[engine],metaMatch,!!before && !old)};
      }
      return row;
    });
    const stats = {};
    for (const engine of ['yandex','google']) {
      const comparableRows = rows.filter(r => r[engine].before !== undefined && r[engine].after !== undefined);
      const currentRows = rows.filter(r => r[engine].after !== undefined);
      const matched = metaMatch && comparableRows.length > 0;
      const population = matched ? comparableRows : currentRows;
      const count = (side, top) => population.filter(r => typeof r[engine][side] === 'number' && r[engine][side] <= top).length;
      stats[engine] = {comparable:matched,total:population.length,currentTotal:currentRows.length,
        newCount:rows.filter(r => r.isNew && r[engine].after !== undefined).length,
        missingCount:rows.filter(r => r[engine].before !== undefined && r[engine].after === undefined).length,
        top3:{before:matched ? count('before',3) : null,after:count('after',3)},
        top10:{before:matched ? count('before',10) : null,after:count('after',10)}};
    }
    return {rows,stats,before,after,metaMatch};
  }
  function rankingSites(rankings, project) {
    const after=rankings?.after;
    if (!after) return [];
    const sites=[{id:'project',name:project.name,url:project.website,snapshot:after,isProject:true},...(rankings.competitors||[])];
    return sites.map(site=>{
      const snapshot=site.snapshot;
      const comparable=snapshot && snapshot.date===after.date && snapshot.region===after.region && snapshot.device===after.device;
      const byId=new Map((snapshot?.rows||[]).map(row=>[row.id,row]));
      const stats={};
      for (const engine of ['yandex','google']) {
        const measured=comparable ? after.rows.map(row=>byId.get(row.id)?.[engine]).filter(value=>value!==undefined) : [];
        stats[engine]={total:measured.length,top3:measured.length ? measured.filter(v=>typeof v==='number'&&v<=3).length : null,
          top10:measured.length ? measured.filter(v=>typeof v==='number'&&v<=10).length : null};
      }
      return {...site,stats,comparable,byId};
    });
  }
  function filterRows(rows, {search='',direction='',trend='all'} = {}) {
    const normalize = text => String(text).toLocaleLowerCase('ru-RU').replaceAll('ё','е').trim();
    return rows.filter(row => {
      if (search && !normalize(row.query).includes(normalize(search))) return false;
      if (direction && row.direction !== direction) return false;
      const kinds = [row.yandex.change.kind,row.google.change.kind];
      if (trend === 'up') return kinds.some(k => ['up','appeared'].includes(k));
      if (trend === 'down') return kinds.some(k => ['down','lost'].includes(k));
      if (trend === 'same') return kinds.includes('same') && kinds.every(k => ['same','no_data'].includes(k));
      if (trend === 'new') return row.isNew;
      return true;
    });
  }
  function performanceView(performance,mode='verified') {
    const rankings=performance?.rankings, before=rankings?.before, after=rankings?.after;
    if (!before || !after || before.region!==after.region || before.device!==after.device || before.depth!==after.depth) return null;
    if (mode==='raw' && rankings.rawBefore && rankings.rawAfter) {
      return rankingsView({before:rankings.rawBefore,after:rankings.rawAfter});
    }
    if (rankings.addedBefore) {
      const baseline=mode==='added' ? rankings.addedBefore : before;
      const ids=new Set(baseline.rows.map(row=>row.id));
      return rankingsView({before:baseline,after:{...after,rows:after.rows.filter(row=>ids.has(row.id))}});
    }
    if (!rankings.includeNewQueries) return rankingsView(rankings);
    const previousIds=new Set(before.rows.map(row=>row.id));
    const added=after.rows.filter(row=>!previousIds.has(row.id)).map(row=>({...row,yandex:null,google:null}));
    return rankingsView({...rankings,before:{...before,rows:[...before.rows,...added]}});
  }
  function filterPerformanceRows(rows, filters={}, cohorts=[]) {
    const selected=filters.cohort && filters.cohort!=='all' ? cohorts.find(cohort=>cohort.id===filters.cohort) : null;
    const ids=selected ? new Set(selected.keywordIds) : null;
    if (filters.cohort && filters.cohort!=='all' && !selected) return [];
    return filterRows(ids?rows.filter(row=>ids.has(row.id)):rows,filters);
  }
  function performanceTopShare(rows,engine,side) {
    const measured=rows.filter(row=>row[engine]?.[side]!==undefined);
    const count=measured.filter(row=>typeof row[engine][side]==='number' && row[engine][side]<=10).length;
    return {count,total:measured.length,percent:measured.length?count/measured.length*100:null};
  }
  function validateSearchConsole(value) {
    const errors=[], add=message=>errors.push('Search Console: '+message), day=86400000;
    const timestamp=value=>{
      if (typeof value!=='string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
      const time=Date.parse(value+'T00:00:00Z');
      return Number.isFinite(time) && new Date(time).toISOString().slice(0,10)===value ? time : null;
    };
    const counts=item=>object(item) && ['impressions','clicks'].every(key=>Number.isSafeInteger(item[key]) && item[key]>=0);
    const length=item=>object(item) && timestamp(item.start)!==null && timestamp(item.end)!==null && timestamp(item.end)>=timestamp(item.start) ? (timestamp(item.end)-timestamp(item.start))/day+1 : null;
    if (!object(value)) return ['Search Console: данные должны быть объектом.'];
    if (typeof value.sourceLabel!=='string' || !value.sourceLabel.trim()) add('не указан источник.');
    for (const side of ['before','after']) {
      if (length(value[side])===null || length(value[side])>366) add('некорректные границы периода.');
      if (!counts(value[side])) add('показы и клики должны быть целыми неотрицательными числами.');
    }
    if (length(value.before)!==null && length(value.after)!==null && (length(value.before)!==length(value.after) || timestamp(value.before.end)>=timestamp(value.after.start))) add('нужны равные по длительности последовательные периоды.');
    const validateDays=(items,side)=>{
      if (!Array.isArray(items) || !items.length || items.length>366) {add('нет дневных значений.');return;}
      items.forEach((item,index)=>{
        if (!object(item) || timestamp(item.date)===null || !counts(item)) add('некорректная дата или значения дня.');
        if (index && object(item) && object(items[index-1]) && timestamp(item.date)!==null && timestamp(items[index-1].date)!==null && timestamp(item.date)!==timestamp(items[index-1].date)+day) add('дни должны идти без пропусков и повторов.');
      });
      if (items.every(item=>object(item) && timestamp(item.date)!==null && counts(item)) && length(value[side])!==null && counts(value[side])) {
        if (items.length!==length(value[side]) || items[0].date!==value[side].start || items.at(-1).date!==value[side].end) add('дни должны точно покрывать период.');
        for (const metric of ['impressions','clicks']) if (items.reduce((total,item)=>total+item[metric],0)!==value[side][metric]) add('сумма дней не совпадает с периодом.');
      }
    };
    validateDays(value.days,'after');
    if (value.beforeDays!==undefined) {
      validateDays(value.beforeDays,'before');
      if (Array.isArray(value.beforeDays) && Array.isArray(value.days) &&
        (value.beforeDays.length!==value.days.length || value.beforeDays.some((item,index)=>object(item) && object(value.days[index]) && timestamp(item.date)!==null && timestamp(value.days[index].date)!==null && item.date.slice(-2)!==value.days[index].date.slice(-2)))) add('сравнение на графике должно совпадать по дням месяца.');
    }
    if (value.export!==undefined) {
      const resource=value.export;
      if (!object(resource) || typeof resource.label!=='string' || !resource.label.trim() || typeof resource.url!=='string' || !safeHref(resource.url) || !/^evidence\/.+\.csv$/i.test(resource.url)) add('выгрузка должна быть безопасным CSV из evidence.');
    }
    if (value.pages!==undefined) {
      if (!Array.isArray(value.pages) || value.pages.length>4) add('примеры страниц должны быть массивом до четырёх строк.');
      else {
        const urls=new Set();
        for (const item of value.pages) {
          const url=object(item) && typeof item.url==='string' ? safeHref(item.url) : null;
          if (!object(item) || typeof item.label!=='string' || !item.label.trim() || !url || !url.startsWith('https://') || urls.has(url) || !['beforeImpressions','afterImpressions'].every(key=>Number.isSafeInteger(item[key]) && item[key]>=0) || item.afterImpressions<=item.beforeImpressions) add('некорректный или повторный пример роста страницы.');
          if (url) urls.add(url);
        }
      }
    }
    return errors;
  }
  function searchConsoleView(value) {
    if (value===undefined || value===null || validateSearchConsole(value).length) return null;
    return {...value,difference:value.after.impressions-value.before.impressions,
      percent:value.before.impressions>0?(value.after.impressions-value.before.impressions)/value.before.impressions*100:null};
  }
  function taskProgress(data, taskId, asOf) {
    let found = null;
    for (const report of [...data.reports].sort((a,b) => a.month.localeCompare(b.month))) {
      if (report.month > asOf) continue;
      for (const work of report.works || []) if (work.taskId === taskId) found = {...work, reportMonth:report.month};
    }
    return found || {status:'planned',taskId};
  }
  function stageStatus(data, stage, asOf) {
    const statuses = stage.tasks.map(task => taskProgress(data, task.id, asOf).status);
    if (statuses.every(s => s === 'done')) return 'done';
    if (statuses.every(s => s === 'moved')) return 'moved';
    if (statuses.some(s => s === 'in_progress' || s === 'done')) return 'in_progress';
    if (statuses.some(s => s === 'moved')) return 'in_progress';
    return 'planned';
  }
  function incomingTasks(data, month, asOf) {
    return data.plan.months.flatMap(stage => stage.tasks.map(task => ({task,originalMonth:stage.month,
      progress:taskProgress(data,task.id,asOf)}))).filter(item => item.originalMonth !== month &&
        item.progress.scheduledMonth === month && item.progress.status === 'moved');
  }
  const tableTaskId = (rowId, month) => `${rowId}@${month}`;
  function planTaskEntries(data) {
    const entries=data.plan.months.flatMap(stage=>stage.tasks.map(task=>({task,stage})));
    const table=data.plan.table;
    if (table) for (const group of table.groups) for (const row of group.rows) {
      for (const month of table.months) if (row.schedule[month] !== null) {
        const phase=row.schedule[month];
        entries.push({task:{id:tableTaskId(row.id,month),title:row.title,summary:row.purpose,why:row.purpose,
          target:typeof phase==='number'?phase:undefined,unit:row.unit},stage:{month},matrixRow:row});
      }
    }
    return entries;
  }
  function validateData(data) {
    const errors = [], check = (condition, message) => { if (!condition) errors.push(message); };
    const validMonth = value => /^\d{4}-(0[1-9]|1[0-2])$/.test(value || '');
    const {project,plan,reports} = data;
    if (!project || !plan || !Array.isArray(reports)) return ['Нужны project, plan и reports.'];
    check(typeof project.id === 'string' && project.id.length > 0,'Не задан идентификатор проекта.');
    check(safeHref(project.website)?.startsWith('https:'),'Некорректный адрес сайта проекта.');
    check(validMonth(project.periodStart) && validMonth(project.periodEnd) && project.periodStart <= project.periodEnd,'Некорректный период проекта.');
    check(plan.projectId === project.id,'План относится к другому клиенту.');
    check(Array.isArray(plan.months),'В плане нет месяцев.');
    if (!Array.isArray(plan.months)) return errors;
    check(JSON.stringify(plan.months.map(m => m.month)) === JSON.stringify(monthRange(project.periodStart, project.periodEnd)),'Месяцы плана должны идти подряд в пределах периода.');
    const taskIds = new Set();
    for (const stage of plan.months) for (const task of stage.tasks || []) {
      check(typeof task.id === 'string' && !taskIds.has(task.id),`Повторный или пустой id задачи: ${task.id}`);
      taskIds.add(task.id);
      check(!!task.title && !!task.why && !!task.outcome,`Не заполнено описание задачи ${task.id}.`);
      for (const page of task.pages || []) check(!!safeHref(page.url),`Некорректная ссылка в задаче ${task.id}.`);
    }
    if (plan.table) {
      const table=plan.table, tableMonths=monthRange(project.periodStart,project.periodEnd), groupIds=new Set(), rowIds=new Set();
      check(table.projectId===project.id,'Таблица плана относится к другому клиенту.');
      check(JSON.stringify(table.months)===JSON.stringify(tableMonths),'Месяцы таблицы не совпадают с периодом проекта.');
      check(Array.isArray(table.intro) && table.intro.length>0 && table.intro.every(p=>typeof p==='string' && p.trim()),'Не заполнен текст над таблицей.');
      check(Array.isArray(table.groups) && table.groups.length>0,'В таблице нет разделов.');
      for (const group of Array.isArray(table.groups)?table.groups:[]) {
        check(!!group.id && !groupIds.has(group.id) && !!group.title,'Повторный или незаполненный раздел таблицы.');groupIds.add(group.id);
        check(Array.isArray(group.rows) && group.rows.length>0,`Нет работ в разделе ${group.id}.`);
        for (const row of Array.isArray(group.rows)?group.rows:[]) {
          check(!!row.id && !rowIds.has(row.id) && !taskIds.has(row.id),`Повторный идентификатор строки ${row.id}.`);rowIds.add(row.id);
          check(!!row.title && !!row.purpose,`Не заполнена работа или цель ${row.id}.`);
          const schedule=row.schedule;
          check(schedule && typeof schedule==='object' && !Array.isArray(schedule),`Нет расписания ${row.id}.`);
          if (!schedule || typeof schedule!=='object' || Array.isArray(schedule)) continue;
          check(JSON.stringify(Object.keys(schedule).sort())===JSON.stringify([...tableMonths].sort()),`Неполное расписание ${row.id}.`);
          for (const month of tableMonths) {
            const phase=schedule[month];
            check(phase===null || (typeof phase==='string' && phase.trim().length>0) || (Number.isInteger(phase) && phase>=0),`Неверная ячейка ${row.id}/${month}.`);
            if (phase!==null && phase!==undefined) taskIds.add(tableTaskId(row.id,month));
          }
          if (Object.values(schedule).some(phase=>typeof phase==='number')) check(typeof row.unit==='string' && !!row.unit.trim(),`Не задана единица объёма ${row.id}.`);
        }
      }
    }
    const months = new Set();
    for (const report of reports) {
      const context = `Месяц ${report.month}`;
      check(report.projectId === project.id,`${context}: данные другого клиента.`);
      check(validMonth(report.month) && !months.has(report.month),`${context}: повторный или некорректный месяц.`);
      months.add(report.month);
      check(report.month === project.baselineMonth || (report.month >= project.periodStart && report.month <= project.periodEnd),`${context}: вне периода проекта.`);
      check(typeof report.published === 'boolean',`${context}: published должен быть true или false.`);
      if (report.kind!==undefined) check(['initial','monthly'].includes(report.kind),`${context}: неизвестный вид отчёта.`);
      if (report.baseline) check(report.month === project.baselineMonth && !report.published,`${context}: некорректная базовая выгрузка.`);
      if (report.traffic) {
        const t = report.traffic;
        if (t.hidden!==undefined) check(typeof t.hidden==='boolean',`${context}: неверная настройка отображения трафика.`);
        if (t.weekly!==undefined) for (const error of validateWeeklyTraffic(t.weekly,report.month)) check(false,`${context}: ${error}.`);
        if (t.daily!==undefined) check(!t.weekly && validDailyTraffic(t,report.month),`${context}: для дневного трафика нужны одинаковые дни двух месяцев и верная сумма визитов.`);
        if (t.adjustment!==undefined) check(validDailyTraffic(t,report.month) && validTrafficAdjustment(t),`${context}: проверьте даты и число исключённых визитов.`);
        check(Number.isInteger(t.visits) && t.visits >= 0,`${context}: визиты должны быть целым неотрицательным числом.`);
        check(typeof t.complete === 'boolean' && !!t.sourceKey && !!t.filterKey,`${context}: не заданы параметры трафика.`);
      }
      const rankingSnapshots=Object.entries(report.rankings||{}).filter(([side])=>side!=='competitors');
      const competitors=report.rankings?.competitors;
      if (competitors!==undefined) check(Array.isArray(competitors),`${context}: конкуренты должны быть массивом.`);
      const competitorIds=new Set();
      const mainRows=new Map((report.rankings?.after?.rows||[]).map(row=>[row.id,row.query]));
      for (const competitor of Array.isArray(competitors)?competitors:[]) {
        check(typeof competitor.id==='string' && !!competitor.id && !competitorIds.has(competitor.id),`${context}: пустой или повторный id конкурента.`);competitorIds.add(competitor.id);
        check(!!competitor.name && !!safeHref(competitor.url),`${context}: не заполнено имя или ссылка конкурента.`);
        check(!!competitor.snapshot,`${context}: нет среза конкурента.`);
        if (competitor.snapshot) {
          const main=report.rankings?.after;
          check(main && ['date','region','device'].every(key=>main[key]===competitor.snapshot[key]),`${context}: замер конкурента должен совпадать по дате, региону и устройству.`);
          for (const row of competitor.snapshot.rows||[]) check(mainRows.get(row.id)===row.query,`${context}: запрос конкурента ${row.id} отсутствует в общем наборе.`);
          rankingSnapshots.push(['competitor:'+competitor.id,competitor.snapshot]);
        }
      }
      for (const [side,snapshot] of rankingSnapshots) {
        if (!snapshot) continue;
        check(['before','after'].includes(side)||side.startsWith('competitor:'),`${context}: неизвестный замер ${side}.`);
        check(/^\d{4}-\d{2}-\d{2}$/.test(snapshot.date || '') && !!snapshot.region && !!snapshot.device,`${context}: не заданы дата, регион или устройство.`);
        check(Number.isInteger(snapshot.depth) && snapshot.depth >= 10,`${context}: глубина проверки должна быть не меньше 10.`);
        check(Array.isArray(snapshot.rows),`${context}: нет строк позиций.`);
        const ids = new Set();
        for (const row of snapshot.rows || []) {
          check(!!row.id && !ids.has(row.id) && !!row.query,`${context}: пустой или повторный id запроса.`);
          ids.add(row.id);
          for (const engine of ['yandex','google']) if (own(row,engine)) check(row[engine] === null ||
            (Number.isInteger(row[engine]) && row[engine] >= 1 && row[engine] <= snapshot.depth),`${context}: неверная позиция ${row.id}/${engine}.`);
        }
      }
      if (report.rankings?.before && report.rankings?.after) {
        check(report.rankings.before.date < report.rankings.after.date,`${context}: начальный замер должен предшествовать итоговому.`);
        const original = new Map((report.rankings.before.rows || []).map(row => [row.id,row.query]));
        for (const row of report.rankings.after.rows || []) if (original.has(row.id)) check(original.get(row.id) === row.query,`${context}: текст запроса ${row.id} изменился при сохранении id.`);
      }
      if (report.performance!==undefined && report.performance!==null) {
        const performance=report.performance, rankings=performance.rankings;
        check(performance && typeof performance==='object' && !Array.isArray(performance),`${context}: performance должен быть объектом.`);
        check(!!rankings?.before && !!rankings?.after,`${context}: для результатов нужны исходный и текущий замеры.`);
        if (performance.intro!==undefined) check(typeof performance.intro==='string',`${context}: вступление результатов должно быть текстом.`);
        if (performance.positionsExport!==undefined) {
          const resource=performance.positionsExport;
          check(resource && typeof resource==='object' && !Array.isArray(resource) && typeof resource.label==='string' && !!resource.label.trim(),`${context}: не заполнена ссылка на выгрузку позиций.`);
          check(typeof resource?.url==='string' && !!safeHref(resource.url) && /^evidence\/.+\.csv$/i.test(resource.url),`${context}: выгрузка позиций должна быть безопасным CSV-файлом из evidence.`);
        }
        if (performance.searchConsole!==undefined && performance.searchConsole!==null) {
          for (const message of validateSearchConsole(performance.searchConsole)) check(false,`${context}: ${message}`);
          const period=performance.searchConsole.after;
          check(typeof period?.start==='string' && typeof period?.end==='string' && period.start.slice(0,7)===report.month && period.end.slice(0,7)===report.month,`${context}: текущие даты Search Console должны относиться к месяцу отчёта.`);
        }
        const performanceSnapshots=[rankings?.before,rankings?.after,rankings?.rawBefore,rankings?.rawAfter,rankings?.addedBefore,
          ...(Array.isArray(rankings?.history)?rankings.history:[])].filter(Boolean);
        if (rankings?.history!==undefined) check(Array.isArray(rankings.history),`${context}: история результатов должна быть массивом.`);
        for (const snapshot of performanceSnapshots) {
          check(/^\d{4}-\d{2}-\d{2}$/.test(snapshot.date||'') && !!snapshot.region && !!snapshot.device,`${context}: не заданы параметры замера результатов.`);
          check(Number.isInteger(snapshot.depth) && snapshot.depth>=10,`${context}: некорректная глубина результатов.`);
          check(Array.isArray(snapshot.rows),`${context}: нет строк результатов.`);
          const ids=new Set();
          for (const row of snapshot.rows||[]) {
            check(typeof row.id==='string' && !!row.id && !ids.has(row.id) && typeof row.query==='string' && !!row.query.trim(),`${context}: пустой или повторный запрос результатов.`);ids.add(row.id);
            for (const engine of ['yandex','google']) if (own(row,engine)) check(row[engine]===null || Number.isInteger(row[engine]) && row[engine]>=1 && row[engine]<=snapshot.depth,`${context}: неверная позиция результатов ${row.id}/${engine}.`);
          }
        }
        if (rankings?.before && rankings?.after) {
          const before=rankings.before, after=rankings.after, byId=new Map((before.rows||[]).map(row=>[row.id,row.query]));
          check(before.date<after.date,`${context}: текущий замер результатов должен быть позже исходного.`);
          check(['region','device','depth'].every(key=>before[key]===after[key]),`${context}: параметры замеров результатов должны совпадать.`);
          check(rankings.includeNewQueries===undefined || typeof rankings.includeNewQueries==='boolean',`${context}: неверное правило сравнения запросов.`);
          const latestIds=new Set((after.rows||[]).map(row=>row.id));
          const namesMatch=(after.rows||[]).every(row=>(rankings.includeNewQueries && !byId.has(row.id)) || byId.get(row.id)===row.query);
          check(namesMatch && (rankings.includeNewQueries ? [...byId.keys()].every(id=>latestIds.has(id)) : byId.size===latestIds.size),`${context}: набор запросов результатов изменился.`);
          const {rawBefore,rawAfter,addedBefore}=rankings;
          if (rawBefore || rawAfter || addedBefore) {
            const sameSet=(snapshot,expected)=>Array.isArray(snapshot?.rows) && snapshot.rows.length===expected.size
              && snapshot.rows.every(row=>expected.get(row.id)===row.query)
              && ['region','device','depth'].every(key=>snapshot[key]===after[key]);
            const added=new Map(after.rows.filter(row=>!byId.has(row.id)).map(row=>[row.id,row.query]));
            check(sameSet(rawBefore,byId) && sameSet(rawAfter,byId) && rawBefore.date===before.date && rawAfter.date===after.date,
              `${context}: исходные замеры должны охватывать те же запросы и даты.`);
            check(sameSet(addedBefore,added) && addedBefore.date>before.date && addedBefore.date<after.date,
              `${context}: первый срез новых запросов не совпадает с расширением списка.`);
          }
        }
        if (performance.cohorts!==undefined) check(Array.isArray(performance.cohorts),`${context}: выборки результатов должны быть массивом.`);
        const knownIds=new Set((rankings?.after?.rows||[]).map(row=>row.id)),cohortIds=new Set();
        for (const cohort of Array.isArray(performance.cohorts)?performance.cohorts:[]) {
          check(typeof cohort.id==='string' && !!cohort.id && cohort.id!=='all' && !cohortIds.has(cohort.id),`${context}: неверная или повторная выборка результатов.`);cohortIds.add(cohort.id);
          check(typeof cohort.label==='string' && !!cohort.label.trim(),`${context}: нет названия выборки результатов.`);
          check(Array.isArray(cohort.keywordIds) && new Set(cohort.keywordIds).size===cohort.keywordIds.length && cohort.keywordIds.every(id=>knownIds.has(id)),`${context}: выборка содержит неизвестные или повторные запросы.`);
        }
      }
      const workIds = new Set(), monthTasks = new Set();
      for (const work of report.works || []) {
        check(!!work.id && !workIds.has(work.id),`${context}: повторный id работы.`); workIds.add(work.id);
        check(taskIds.has(work.taskId) && !monthTasks.has(work.taskId),`${context}: неизвестная или повторная taskId ${work.taskId}.`); monthTasks.add(work.taskId);
        check(own(STATUS,work.status),`${context}: неизвестный статус работы.`);
        check(!!work.title && !!work.summary && !!work.why,`${context}: не заполнено описание работы ${work.id}.`);
        if (work.resultBullets !== undefined) check(Array.isArray(work.resultBullets) && work.resultBullets.every(item => typeof item === 'string' && !!item.trim()),`${context}: resultBullets работы ${work.id} должен быть массивом непустых строк.`);
        if (work.status === 'done') check(!!work.result && !!work.evidence?.length,`${context}: выполненная работа ${work.id} требует результата и подтверждения.`);
        if (work.status === 'moved') check(!!work.reason && validMonth(work.scheduledMonth) && work.scheduledMonth > report.month && work.scheduledMonth <= project.periodEnd,`${context}: перенос требует причины и следующего месяца в пределах плана.`);
        if (work.completedCount !== undefined) check(Number.isInteger(work.completedCount) && work.completedCount >= 0,`${context}: некорректный фактический объём.`);
        if (work.targetCount !== undefined) check(Number.isInteger(work.targetCount) && work.targetCount > 0,`${context}: некорректный плановый объём.`);
        if (work.status === 'done' && work.completedCount !== undefined && work.targetCount !== undefined && work.completedCount < work.targetCount) check(!!work.reason,`${context}: уменьшение выполненного объёма требует пояснения.`);
        for (const evidence of work.evidence || []) {
          check(['link','comparison','table'].includes(evidence.type) && !!evidence.label,`${context}: некорректное подтверждение.`);
          if (evidence.type === 'link') check(!!safeHref(evidence.url),`${context}: небезопасная ссылка подтверждения.`);
          if (evidence.type === 'comparison') check(!!evidence.before && !!evidence.after,`${context}: не заполнено сравнение.`);
          if (evidence.type === 'table') check(Array.isArray(evidence.columns) && evidence.columns.length > 0 && Array.isArray(evidence.rows) && evidence.rows.length > 0,`${context}: пустая таблица подтверждений.`);
        }
      }
      if (report.workEntries !== undefined) {
        check(Array.isArray(report.workEntries),`${context}: порядок работ должен быть массивом.`);
        const entryIds=new Set();
        for (const entry of Array.isArray(report.workEntries) ? report.workEntries : []) {
          check(object(entry) && typeof entry.id === 'string' && /^[a-z0-9][a-z0-9-]*$/.test(entry.id) && !entryIds.has(entry.id),`${context}: некорректный или повторный id в разделе работ.`);
          if (!object(entry)) continue;
          entryIds.add(entry.id);
          check(Array.isArray(entry.taskIds) && entry.taskIds.length>0 && new Set(entry.taskIds).size===entry.taskIds.length && entry.taskIds.every(id=>monthTasks.has(id)),`${context}: работа ${entry.id} ссылается на неизвестное выполнение плана.`);
          check(['title','summary','why'].every(key=>typeof entry[key]==='string' && entry[key].trim()),`${context}: не заполнено описание работы ${entry.id}.`);
          check(entry.published===undefined || typeof entry.published==='boolean',`${context}: неверная настройка публикации работы ${entry.id}.`);
          check(entry.details===undefined || typeof entry.details==='boolean',`${context}: неверная настройка подробностей ${entry.id}.`);
          const sections=entry.sections ?? [];
          check(Array.isArray(sections),`${context}: неверные разделы работы ${entry.id}.`);
          check(entry.details===false || (typeof entry.result==='string' && entry.result.trim()) || (Array.isArray(sections) && sections.length>0),`${context}: у работы ${entry.id} нет подробностей.`);
          for (const section of Array.isArray(sections) ? sections : []) {
            check(object(section) && typeof section.title==='string' && section.title.trim(),`${context}: отсутствует заголовок раздела работы ${entry.id}.`);
            if (!object(section)) continue;
            check(section.collapsible===undefined || typeof section.collapsible==='boolean',`${context}: неверная настройка раскрытия раздела ${entry.id}.`);
            check(section.bullets===undefined || (Array.isArray(section.bullets) && section.bullets.every(item=>typeof item==='string' && item.trim())),`${context}: некорректный список работы ${entry.id}.`);
            check(section.afterText===undefined || (typeof section.afterText==='string' && section.afterText.trim()),`${context}: неверный текст после списка или таблицы работы ${entry.id}.`);
            if (section.table!==undefined) {
              const table=section.table;
              check(object(table) && Array.isArray(table.columns) && table.columns.length>0 && table.columns.every(cell=>typeof cell==='string' && cell.trim())
                && Array.isArray(table.rows) && table.rows.length>0 && table.rows.every(row=>Array.isArray(row) && row.length===table.columns.length && row.every(cell=>typeof cell==='string')),
              `${context}: некорректная таблица раздела работы ${entry.id}.`);
            }
            check(section.code===undefined || (typeof section.code==='string' && section.code.trim()),`${context}: некорректный фрагмент кода работы ${entry.id}.`);
            check(section.fullImages===undefined || typeof section.fullImages==='boolean',`${context}: неверная настройка снимков работы ${entry.id}.`);
            const links=section?.links ?? [];
            check(Array.isArray(links) && links.every(item=>object(item) && typeof item.label==='string' && item.label.trim() && safeHref(item.url)),`${context}: некорректная ссылка работы ${entry.id}.`);
          }
        }
      }
    }
    for (const month of monthRange(project.periodStart,project.periodEnd)) check(months.has(month),`Отсутствует файл месяца ${month}.`);
    return errors;
  }
  return {MONTHS,STATUS,monthLabel,previousMonth,monthRange,safeHref,defaultMonth,getReport,trafficComparison,trafficHistory,weeklyTrafficView,dailyTrafficView,
    rankChange,rankingsView,rankingSites,filterRows,performanceView,filterPerformanceRows,performanceTopShare,validateSearchConsole,searchConsoleView,taskProgress,stageStatus,incomingTasks,tableTaskId,planTaskEntries,validateData};
});
