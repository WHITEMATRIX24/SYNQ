export type Role = 'superadmin' | 'admin' | 'lead' | 'employee' | 'intern';
export type Division = 'tech' | 'bd';

export interface Profile {
  id: string;
  username: string;
  name: string;
  role: Role;
  division: Division | null;
  team_id: number | null;
  active: boolean;
  avatar_url: string | null;
}

export interface Attendance {
  id: number;
  user_id: string;
  date: string;
  punch_in: string;       // first punch-in of the day
  punch_out: string | null; // last punch-out of the day; null while working (either shift)
  in_2: string | null;      // a team lead's second shift: when it started
  out_1: string | null;     // when the first shift ended (the break runs from out_1 to in_2)
  corrected_at?: string | null; // set when an approved correction changed this day
}

/* ---------------- leave, WFH, holidays, punch corrections ---------------- */
export type LeaveKind = 'sick' | 'casual' | 'half' | 'wfh';
export type RequestStatus = 'pending' | 'approved' | 'rejected' | 'cancelled';

/** A company day: a holiday (nobody is absent) or a work-from-home day (everyone works from home and punches in as usual). */
export type DayKind = 'holiday' | 'wfh';
export interface Holiday {
  day: string;
  name: string;
  kind: DayKind;
}

export interface LeaveRequest {
  id: number;
  user_id: string;
  kind: LeaveKind;
  starts_on: string;
  ends_on: string;
  reason: string | null;
  status: RequestStatus;
  decided_by_name: string | null;
  decided_at: string | null;
  decision_note: string | null;
  created_at: string;
}

/** A request to fix a missed punch-out (want_in null) or to record a whole day that was never punched (want_in set). */
export interface Correction {
  id: number;
  user_id: string;
  date: string;
  want_in: string | null;
  want_out: string;
  reason: string;
  status: RequestStatus;
  decided_by_name: string | null;
  decided_at: string | null;
  decision_note: string | null;
  created_at: string;
}

export interface Task {
  id: number;
  user_id: string;
  date: string;
  title: string;
  created_by: string | null;
  created_by_name: string | null;
  rating: number | null;
  feedback: string | null;
  rated_by_name: string | null;
  rated_at: string | null;
  ceo_reaction: 1 | -1 | null;
  ceo_reacted_by_name: string | null;
}

/** A to-do or note the CEO (or super admin) sends to one person. */
export interface Message {
  id: number;
  kind: 'todo' | 'note';
  body: string;
  from_name: string | null;
  created_at: string;
  read_at: string | null;
  done_at: string | null;
}

export interface Team {
  id: number;
  name: string;
  division: Division;
  lead_id: string | null;
}

export interface Clock {
  today: string;
  tz: string;
}

export type ActionResult = { ok: true; message?: string } | { ok: false; error: string };

/* ---------------- incentive sprints ---------------- */
export type ProjectKind = 'client' | 'internal' | 'tool';
/** The claim form's milestone list, in its order. */
export type Milestone = 'takeover' | 'mvp' | 'uat' | 'uat_fix' | 'production' | 'other';
export type SprintStatus = 'open' | 'submitted' | 'approved' | 'returned';
/** A trainee joined the team this month / none joined, HR notified and exception requested / none joined. */
export type TraineeKpi = 'yes' | 'exception' | 'no';

export interface Project {
  id: number;
  name: string;
  kind: ProjectKind;
  client: string | null;
  archived: boolean;
  created_by: string | null;
}

/** One lead's claim for one sprint. */
export interface Sprint {
  id: number;
  lead_id: string;
  starts_on: string;
  ends_on: string;
  trainee_kpi: TraineeKpi | null;
  extras: string | null;
  notes: string | null;
  status: SprintStatus;
  submitted_at: string | null;
  reviewed_at: string | null;
  reviewer_name: string | null;
  amount: number | null;
  review_note: string | null;
}

export interface SprintTarget {
  id: number;
  sprint_id: number;
  project_id: number;
  milestone: Milestone;
  title: string;
  done_on: string | null;
  evidence: string | null;
}

/* ---------------- client portal ---------------- */
/** A client's sign-in: a clients row and never a profiles row, so no staff list, report or message ever includes them. */
export interface ClientAccount {
  id: string;
  username: string;
  name: string;    // the contact person
  company: string;
  active: boolean;
}

export type ProjectRequestStatus = 'waiting' | 'accepted' | 'declined';
/** A client asking for a new project. An accepted one points at the project it became. */
export interface ProjectRequest {
  id: number;
  client_id: string;
  name: string;
  details: string;
  wanted_by: string | null;
  status: ProjectRequestStatus;
  project_id: number | null;
  decided_at: string | null;
  decision_note: string | null;
  created_at: string;
}

/* ---------------- project modules ---------------- */
export type ModuleStatus = 'planned' | 'building' | 'testing' | 'done' | 'on_hold';
/** One part of a project, with the person in charge of it. Clients see every field. */
export interface ProjectModule {
  id: number;
  project_id: number;
  name: string;
  details: string | null;
  status: ModuleStatus;
  progress: number; // 0-100; 100 when done
  owner_id: string | null;
  due_on: string | null;
  updated_at: string;
}

/* ---------------- business development ---------------- */
export type DealStage = 'lead' | 'contacted' | 'meeting' | 'proposal' | 'negotiation' | 'won' | 'lost';
export type TouchKind = 'call' | 'email' | 'meeting' | 'note';
/** A deal in the BD pipeline. */
export interface Deal {
  id: number;
  company: string;
  contact: string | null;
  need: string | null;
  stage: DealStage;
  value: number | null;
  owner_id: string | null;
  next_step: string | null;
  follow_up_on: string | null;
  lost_reason: string | null;
  closed_on: string | null;
  project_id: number | null;
  created_by: string | null;
  updated_at: string;
}


/* ---------------- the tech leads' day planner ---------------- */
export type BlockKind = 'focus' | 'meeting' | 'review' | 'admin' | 'break';
export interface PlanBlock {
  id: number;
  day: string;
  starts: number; // minutes after midnight
  ends: number;
  title: string;
  kind: BlockKind;
  project_id: number | null;
  note: string | null;
  done: boolean;
}
