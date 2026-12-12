// Core types shared by the web app and the backend functions.
// Plain data only, so the same rules run in the browser, in Lambda and in tests.

export type Colour = 'green' | 'amber' | 'red' | 'grey';
export type Verdict = 'GO' | 'HOLD' | 'CANT_TELL';
export type SignalGroup = 'health' | 'people' | 'change' | 'evidence' | 'timing';

/** A link to the evidence behind a colour, so every finding can be checked. */
export interface Receipt {
  label: string;
  url?: string;
}

export interface Signal {
  id: string;
  group: SignalGroup;
  title: string;
  colour: Colour;
  /** One plain sentence saying why it has this colour. */
  detail: string;
  /** A red here forces HOLD; a grey here forces CAN'T TELL. */
  stopTheLine: boolean;
  /** "real" reads a live source; "simulated" reads seeded data behind the same shape. */
  source: 'real' | 'simulated';
  receipts: Receipt[];
  /** True when the colour can change with the clock (rota, holidays, calendars). */
  timeDependent?: boolean;
  /** For signals about how long ago something happened: its age in hours when read. */
  ageHours?: number;
}

export interface VerdictResult {
  verdict: Verdict;
  /** Plain-language reasons, most important first. */
  reasons: string[];
  /** For GO: the ambers to keep an eye on. */
  watch: string[];
  /** The signals that drove the verdict. */
  drivers: string[];
}
