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
  punch_in: string;
  punch_out: string | null;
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
