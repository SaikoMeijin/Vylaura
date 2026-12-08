/**
 * Who was here, and when.
 *
 * `status: null` is NOT absent. It means nobody has marked this person for
 * this day yet, and the two must never be shown the same way - an unmarked
 * sheet would otherwise read as a salon where nobody turned up.
 */
export type AttendanceStatus = "present" | "absent" | "leave";

export type AttendancePerson = {
  staffId: string;
  staffName: string;
  branchId: string;
  /** Null = not yet marked. */
  status: AttendanceStatus | null;
  checkInAt: string | null;
  checkOutAt: string | null;
  /** Decimal hours as a string, e.g. "8.50". Null while a shift is open. */
  hours: string | null;
  notes: string | null;
};

/** GET /attendance */
export type AttendanceSheet = {
  date: string;
  people: AttendancePerson[];
  summary: {
    total: number;
    present: number;
    absent: number;
    leave: number;
    /** The number that decides whether the owner is finished for the day. */
    unmarked: number;
  };
};

/** POST /attendance. Times are a salon-local wall clock, "HH:mm". */
export type MarkAttendanceInput = {
  staffId: string;
  date: string;
  status: AttendanceStatus;
  checkIn?: string | null;
  checkOut?: string | null;
  notes?: string | null;
};

export type AttendanceDay = {
  workDate: string;
  status: AttendanceStatus;
  checkInAt: string | null;
  checkOutAt: string | null;
  notes: string | null;
  hours: string | null;
};

/** GET /attendance/:staffId */
export type AttendanceHistory = {
  staff: { id: string; name: string };
  from: string;
  to: string;
  days: AttendanceDay[];
  totals: {
    daysPresent: number;
    daysAbsent: number;
    daysLeave: number;
    hours: string;
  };
};
