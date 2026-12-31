import { verified } from '../../supabase/functions/_shared/organize';
import type { Item } from './inbox';
import { schedule } from './planner';

export function organized(value: unknown, text: string, consent: boolean, now = new Date()): Item[] {
  return verified(value, text, consent).items.map(({ kind, quote }) => {
    const review: Item = {
      id: crypto.randomUUID(),
      kind: 'Review',
      title: quote,
      day: '',
      time: '',
      minutes: '',
      amount: '',
      link: '',
      days: '',
      chosen: false,
    };
    if (
      kind === 'Review' ||
      /\?|(?:\b(?:maybe|perhaps|unsure|possibly|next|someday|yesterday|monday|tuesday|wednesday|thursday|friday|saturday|sunday|instead|either|not|cancel|transfer)\b)|\d\/\d/i.test(
        quote,
      )
    )
      return review;
    const dates = quote.match(/\b(?:tomorrow|today|\d{4}-\d{2}-\d{2})\b/gi) ?? [];
    const times = quote.match(/\b\d{1,2}:\d{2}\b/g) ?? [];
    const day = dates.length ? schedule('on ' + dates[0], now).due : '';
    if (
      dates.length > 1 ||
      (dates.length && !day) ||
      times.length > 1 ||
      times.some((t) => !/^([01]\d|2[0-3]):[0-5]\d$/.test(t))
    )
      return review;
    const item = { ...review, kind };
    if (['Task', 'Goal', 'Event', 'Expense', 'Income'].includes(kind)) item.day = day;
    if (kind === 'Event') {
      item.time = times[0] ?? '';
      const duration = /\b(\d{1,4})\s*min(?:ute)?s?\b/i.exec(quote);
      if (duration && Number(duration[1]) <= 1440) item.minutes = duration[1];
    }
    if (kind === 'Habit')
      item.days = /\bweekdays\b/i.test(quote)
        ? '12345'
        : /\bweekends\b/i.test(quote)
          ? '06'
          : /\b(daily|every day)\b/i.test(quote)
            ? '0123456'
            : '';
    if (kind === 'Expense' || kind === 'Income') {
      const incoming = /\b(income|received|earned)\b/i.test(quote),
        outgoing = /\b(expense|spent|paid|bought)\b/i.test(quote);
      const a = /\bGHS\s*(\d{1,10}(?:\.\d{1,2})?)(?!\w|[.,]\d)/i.exec(quote);
      if (
        !consent ||
        incoming === outgoing ||
        incoming !== (kind === 'Income') ||
        !a ||
        !Number(a[1]) ||
        quote.length > 100 ||
        /[-+]\s*GHS/i.test(quote) ||
        /\d/.test(quote.replace(a[0], '').replace(dates[0] ?? '', ''))
      )
        return review;
      item.amount = a[1];
    }
    return item;
  });
}
