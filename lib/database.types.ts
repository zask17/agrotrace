export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[];

type Table<Row> = {
  Row: Row;
  Insert: Partial<Row>;
  Update: Partial<Row>;
  Relationships: [];
};

export type Role = "farmer" | "distributor" | "consumer" | "admin";
export type ApprovalStatus = "pending" | "approved" | "rejected" | "suspended";

export type Profile = {
  id: string;
  full_name: string;
  email: string;
  role_id: string;
  role: Role;
  approval_status: ApprovalStatus;
  created_at: string;
};

export type ProfileAccess = Profile & {
  role_name: string;
};

export type RoleRow = {
  id: string;
  slug: Role;
  name: string;
  description: string | null;
  created_at: string;
};

export type Batch = {
  id: string;
  created_by: string;
  product_name: string;
  commodity: string;
  variety: string | null;
  category: string;
  volume: number;
  volume_unit: string;
  farmer_name: string;
  farmer_group: string | null;
  origin: string;
  planted_at: string | null;
  harvested_at: string | null;
  cultivation: string | null;
  processing: string | null;
  packaging: string | null;
  distribution: string | null;
  status: string;
  is_public: boolean;
  locked_at: string | null;
  expires_at: string | null;
  created_at: string;
};

export type TraceEvent = {
  id: string;
  batch_id: string;
  actor_id: string | null;
  event_type: string;
  title: string;
  description: string | null;
  location: string | null;
  temperature_c: number | null;
  occurred_at: string;
  event_hash: string;
};

export type Review = {
  id: string;
  batch_id: string;
  author_id: string | null;
  author_name: string;
  rating: number;
  comment: string;
  status: string;
  created_at: string;
};

export type Shipment = {
  id: string;
  batch_id: string;
  farmer_id: string;
  distributor_id: string | null;
  status: string;
  pickup_location: string;
  destination: string;
  requested_at: string;
  completed_at: string | null;
};

export type Farm = {
  id: string;
  owner_id: string;
  name: string;
  group_name: string | null;
  location: string;
  latitude: number | null;
  longitude: number | null;
  area_hectares: number | null;
  certifications: string[];
  created_at: string;
};

export type DistributorService = {
  id: string;
  owner_id: string;
  name: string;
  vehicle_type: string;
  capacity_kg: number;
  service_area: string;
  price: number;
  price_unit: string;
  sla_hours: number | null;
  special_handling: string | null;
  is_active: boolean;
  created_at: string;
};

export type ShipmentCheckpoint = {
  id: string;
  shipment_id: string;
  actor_id: string;
  status: string;
  location: string | null;
  temperature_c: number | null;
  notes: string | null;
  evidence_path: string | null;
  created_at: string;
};

export type SavedBatch = {
  user_id: string;
  batch_id: string;
  created_at: string;
};

export type ScanLog = {
  id: string;
  batch_id: string | null;
  user_id: string | null;
  scanned_at: string;
};

export type ModerationLog = {
  id: string;
  actor_id: string | null;
  target_type: string;
  target_id: string;
  action: string;
  note: string | null;
  created_at: string;
};

export type Database = {
  public: {
    Tables: {
      roles: Table<RoleRow>;
      profiles: Table<Profile>;
      batches: Table<Batch>;
      trace_events: Table<TraceEvent>;
      reviews: Table<Review>;
      shipments: Table<Shipment>;
      farms: Table<Farm>;
      distributor_services: Table<DistributorService>;
      shipment_checkpoints: Table<ShipmentCheckpoint>;
      saved_batches: Table<SavedBatch>;
      scan_logs: Table<ScanLog>;
      moderation_logs: Table<ModerationLog>;
    };
    Views: {
      profile_access: {
        Row: ProfileAccess;
        Relationships: [];
      };
    };
    Functions: {
      is_admin: { Args: Record<string, never>; Returns: boolean };
      set_user_access: {
        Args: {
          target_user_id: string;
          new_role: Role;
          new_approval_status: ApprovalStatus;
        };
        Returns: boolean;
      };
    };
    Enums: Record<string, never>;
    CompositeTypes: Record<string, never>;
  };
};
