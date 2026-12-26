/** A question Claude put to the person mid-turn, and which answers were picked. */
export type Ask = {
  question: string
  options: { label: string; isChosen: boolean }[]
}

/** Which way a road leads off from where the conversation stands. */
export type RoadKind = 'deeper' | 'challenge' | 'sideways' | 'zoom-out' | 'wildcard' | 'asked'

/** One message the person could send next, and where it might lead. */
export type Road = {
  kind: RoadKind
  /** The message, as the person would type it. */
  text: string
  /** A few words that name the road; '' when the model gave none. */
  lead: string
  /** Why it is worth a look, in a line; '' with none. */
  why: string
  /** Where it could lead after that, a few words each. */
  then: string[]
  /** The person starred it: it stays within reach until used or let go. */
  isHeld?: boolean
  /** Its words draw on the person's own notes (their instructions, what is remembered of them). */
  isPersonal?: boolean
  /** Charted by the session's own model with the whole conversation before it. */
  isDeep?: boolean
  /** Where the road would lead: the session's own model's answer to it, unsent. */
  preview?: {
    text: string
    lands: string
    /** An agent did the work in a worktree of its own: no draft, the thing itself. */
    isReal?: boolean
    /** That agent is still at it. */
    isRunning?: boolean
    /** Where that agent's changes are: its worktree, its branch, and the commit it started from. */
    worktree?: string
    branch?: string
    base?: string
  }
  /** The roads on from this one, once the person has looked down it. */
  kids?: Road[]
}

export type TreeRow = {
  id: string
  /** Rail glyphs drawn before the mark, two characters a lane. */
  prefix: string
  /** The rails of the rows hung beneath this one (its roads not taken). */
  under: string
  /** The prompt on one line, cut for a row. */
  text: string
  /** More of the prompt, for the card of a picked row. */
  body: string
  /** The first line of Claude's last reply in the turn; '' with none. */
  gist: string
  /** How many tool calls the turn made. */
  tools: number
  /** On the path from the first prompt to where the conversation stands. */
  isActive: boolean
  /** The newest prompt of the active path. */
  isHead: boolean
  /** How many prompts follow this one directly; over 1 is a fork. */
  branches: number
  asks: Ask[]
}

export type TreeView = {
  status: 'idle' | 'loading' | 'ready' | 'error'
  note: string
  session: string
  title: string
  isCurrent: boolean
  origin: string
  prompts: number
  forks: number
  /** Turns where a road divided: a fork, or a question Claude asked. */
  decisions: number
  hidden: number
  position: number
  total: number
  rows: TreeRow[]
}

/**
 * A turn that picked something up from elsewhere on the map: a road passed
 * over at an earlier turn and sent later, or a branch left behind and brought in.
 */
export type Picked = {
  /** The turn it came from: where the road was offered, or the tip of the branch. */
  from: string
  kind: RoadKind | 'merge'
  /** A few words naming what was picked up. */
  lead: string
  /** The road's own message, to tell it from the turn's other roads; '' for a branch. */
  text: string
}

/** What the person is doing with the tree, apart from what the file says. */
export type Mind = {
  /** The picked row's id; '' with none. */
  selected: string
  /** Whether paths forward are charted after each turn without being asked. */
  isAuto: boolean
  /** Roads on from a turn, by the turn's id: those taken and those not. */
  nexts: Record<string, Road[]>
  /** A few words naming a turn, by the turn's id; '' when none was found. */
  titles: Record<string, string>
  /** Where the conversation stands, in a line. */
  here: string
  /** What the person is after in this conversation, in their words; '' when unsaid. */
  goal: string
  /** How the conversation has moved away from the goal, in a line; '' while it serves it or none is set. */
  drift: string
  /** Roads the person turned down, named: not to be offered again. */
  nope: string[]
  /** Where a turn's message came from when not from the turn before it, by the turn's id. */
  links: Record<string, Picked>
  /** Turns the person pinned, by id, each with their note ('' for none). */
  pins: Record<string, string>
  /** The turn a rewind left the conversation at, until the next prompt; '' with none. */
  parked: string
  /** Counts the notes, so the same words twice are still two notes. */
  noteN: number
  /** The turn whose paths are being charted now; '' with none. */
  busy: string
  note: string
}

/** The bridge to the map in the browser. */
export type Link = {
  /** The person asked for the map in this session. */
  isOn: boolean
  /** The bridge has said it is listening. */
  isUp: boolean
  port: number
  token: string
}

declare module 'claude-code' {
  interface PluginState {
    braidway: { view: Shaped<TreeView>; mind: Shaped<Mind>; link: Shaped<Link> }
  }
}
