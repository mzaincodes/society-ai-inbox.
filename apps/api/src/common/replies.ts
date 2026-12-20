import { toLac } from './normalize';

/**
 * Replies sent to the sender in the chatbox. Everything in them comes from the database
 * (plot ids, sizes, prices), never from the model's own wording, so the AI cannot promise
 * a plot or a price that doesn't exist.
 */

export interface PlotOption {
  plotId: string;
  sizeMarla: number;
  listPrice: number;
}

export interface Availability {
  block?: string;
  sizeMarla?: number;
  budgetMax?: number;
  /** all available plots that match; `plots` holds the first few */
  total: number;
  plots: PlotOption[];
  /** only when nothing matched: the nearest options and which criterion was relaxed */
  alternatives?: { relaxed: 'block' | 'budget'; plots: PlotOption[] };
}

const plotList = (plots: PlotOption[], withSize: boolean) =>
  plots.map((p) => `${p.plotId} (${withSize ? `${p.sizeMarla} marla, ` : ''}${toLac(p.listPrice)})`).join(', ');

/** e.g. "Ji haan, Block B mein 10 marla ke 4 plot available hain: B-126 (79 lac), … Hamari team booking ke liye aap se rabta karegi." */
export function availabilityText(a: Availability, urdu: boolean): string {
  const n = a.total;
  const listedAll = a.plots.length >= n;

  if (urdu) {
    const where = a.block ? `Block ${a.block} mein ` : '';
    const budget = a.budgetMax ? ` (budget ${toLac(a.budgetMax)} tak)` : '';
    if (n > 0) {
      const head = `Ji haan, ${where}${a.sizeMarla ? `${a.sizeMarla} marla ke ` : ''}${n} plot available ${n === 1 ? 'hai' : 'hain'}${budget}`;
      const list = plotList(a.plots, !a.sizeMarla);
      return `${listedAll ? `${head}: ${list}.` : `${head}. Kuch yeh hain: ${list}.`} Hamari team booking ke liye aap se rabta karegi.`;
    }
    let text = `Maazrat, is waqt ${where}${a.sizeMarla ? `${a.sizeMarla} marla ka ` : ''}koi plot available nahi${budget}.`;
    if (a.alternatives?.plots.length) {
      const lead = a.alternatives.relaxed === 'block' ? 'Doosre blocks mein yeh available hain' : 'Thore zyada budget mein yeh available hain';
      text += ` ${lead}: ${plotList(a.alternatives.plots, !a.sizeMarla)}.`;
    }
    return `${text} Hamari team aap se rabta karegi.`;
  }

  const size = a.sizeMarla ? `${a.sizeMarla}-marla ` : '';
  const where = a.block ? ` in Block ${a.block}` : '';
  const budget = a.budgetMax ? ` within ${toLac(a.budgetMax)}` : '';
  if (n > 0) {
    const head = `Yes, ${n} plot${n === 1 ? '' : 's'}${a.sizeMarla ? ` of ${a.sizeMarla} marla` : ''} ${n === 1 ? 'is' : 'are'} available${where}${budget}`;
    const list = plotList(a.plots, !a.sizeMarla);
    return `${listedAll ? `${head}: ${list}.` : `${head}, including: ${list}.`} Our team will contact you about booking.`;
  }
  let text = `Sorry, no ${size}plot is available${where}${budget} right now.`;
  if (a.alternatives?.plots.length) {
    const lead = a.alternatives.relaxed === 'block' ? 'Available in other blocks' : 'Available slightly above your budget';
    text += ` ${lead}: ${plotList(a.alternatives.plots, !a.sizeMarla)}.`;
  }
  return `${text} Our team will contact you.`;
}
