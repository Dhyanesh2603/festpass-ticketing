export type UserRole = "ATTENDEE" | "ORGANIZER";

export type SeatStatus = "AVAILABLE" | "HELD" | "BOOKED";

export type SeatSection = "FRONT" | "MID" | "BALCONY";

export type BookingStatus =
  | "PENDING"
  | "CONFIRMED"
  | "EXPIRED"
  | "CANCELLED"
  | "FAILED"
  | "REFUND_REQUIRED"
  | "REFUNDED";

export type TicketStatus = "VALID" | "CHECKED_IN" | "REVOKED";

export type PaymentMode = "RAZORPAY_LIVE" | "SIMULATOR";

export type CheckInOutcome =
  | "GRANTED"
  | "ALREADY_CHECKED_IN"
  | "INVALID_SIGNATURE"
  | "NOT_FOUND"
  | "REVOKED"
  | "WRONG_EVENT";

export interface SessionUser {
  id: string;
  name: string;
  email: string;
  phone: string | null;
  collegeId: string | null;
  role: UserRole;
}

export interface EventDetails {
  id: string;
  title: string;
  subtitle: string;
  description: string;
  venue: string;
  eventDate: string;
  doorsOpen: string;
  totalCapacity: number;
  ticketPricePaise: number;
  holdDurationSeconds: number;
  maxSeatsPerUser: number;
  status: string;
}

export interface SeatView {
  id: number;
  seatLabel: string;
  rowLabel: string;
  seatNumber: number;
  section: SeatSection;
  status: SeatStatus;
  holdExpiresAt: string | null;
  isMine: boolean;
  bookingId?: string | null;
  holderName?: string | null;
  holderEmail?: string | null;
}

export interface EventSnapshot {
  event: EventDetails;
  seats: SeatView[];
  counts: {
    total: number;
    available: number;
    held: number;
    booked: number;
  };
  paymentMode: PaymentMode;
  razorpayKeyId: string | null;
  serverTime: string;
  activeBooking: {
    id: string;
    bookingRef: string;
    seatLabels: string[];
    amountPaise: number;
    expiresAt: string;
    razorpayOrderId: string | null;
  } | null;
}

export interface TicketView {
  id: string;
  ticketCode: string;
  bookingId: string;
  bookingRef: string;
  seatLabel: string;
  qrToken: string;
  status: TicketStatus;
  checkedInAt: string | null;
  createdAt: string;
  attendeeName?: string;
  attendeeEmail?: string;
  eventTitle?: string;
  eventVenue?: string;
  eventDate?: string;
  doorsOpen?: string;
}

export interface BookingView {
  id: string;
  bookingRef: string;
  eventId: string;
  userId: string;
  seatCount: number;
  seatLabels: string[];
  amountPaise: number;
  currency: string;
  status: BookingStatus;
  expiresAt: string;
  razorpayOrderId: string | null;
  razorpayPaymentId: string | null;
  paymentMode: PaymentMode;
  paymentVerifiedVia: string | null;
  failureReason: string | null;
  refundId: string | null;
  refundReason: string | null;
  refundedAt: string | null;
  confirmedAt: string | null;
  createdAt: string;
  updatedAt: string;
  userName?: string;
  userEmail?: string;
  userCollegeId?: string | null;
  tickets?: TicketView[];
}
