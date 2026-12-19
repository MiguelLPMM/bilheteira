export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "17.1"
  }
  graphql_public: {
    Tables: {
      [_ in never]: never
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      graphql: {
        Args: {
          extensions?: Json
          operationName?: string
          query?: string
          variables?: Json
        }
        Returns: Json
      }
    }
    Enums: {
      [_ in never]: never
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
  public: {
    Tables: {
      access_log: {
        Row: {
          action: Database["public"]["Enums"]["access_action"]
          created_at: string
          id: number
          profile_id: string | null
          session_id: string
          ticket_id: string | null
        }
        ComputedFields: never
        Insert: {
          action: Database["public"]["Enums"]["access_action"]
          created_at?: string
          id?: never
          profile_id?: string | null
          session_id: string
          ticket_id?: string | null
        }
        Update: {
          action?: Database["public"]["Enums"]["access_action"]
          created_at?: string
          id?: never
          profile_id?: string | null
          session_id?: string
          ticket_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "access_log_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "access_log_session_id_fkey"
            columns: ["session_id"]
            isOneToOne: false
            referencedRelation: "sessions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "access_log_ticket_id_fkey"
            columns: ["ticket_id"]
            isOneToOne: false
            referencedRelation: "tickets"
            referencedColumns: ["id"]
          },
        ]
      }
      attendees: {
        Row: {
          checked_in_at: string | null
          created_at: string
          id: string
          list_id: string
          match_status: Database["public"]["Enums"]["match_status"]
          paid_at: string | null
          paid_marked_by: string | null
          position: number
          profile_id: string | null
          raw_name: string
          session_id: string
        }
        ComputedFields: never
        Insert: {
          checked_in_at?: string | null
          created_at?: string
          id?: string
          list_id: string
          match_status?: Database["public"]["Enums"]["match_status"]
          paid_at?: string | null
          paid_marked_by?: string | null
          position: number
          profile_id?: string | null
          raw_name: string
          session_id: string
        }
        Update: {
          checked_in_at?: string | null
          created_at?: string
          id?: string
          list_id?: string
          match_status?: Database["public"]["Enums"]["match_status"]
          paid_at?: string | null
          paid_marked_by?: string | null
          position?: number
          profile_id?: string | null
          raw_name?: string
          session_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "attendees_list_id_fkey"
            columns: ["list_id"]
            isOneToOne: false
            referencedRelation: "session_lists"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "attendees_paid_marked_by_fkey"
            columns: ["paid_marked_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "attendees_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "attendees_session_id_fkey"
            columns: ["session_id"]
            isOneToOne: false
            referencedRelation: "sessions"
            referencedColumns: ["id"]
          },
        ]
      }
      calendar_tokens: {
        Row: {
          created_at: string
          profile_id: string
          token: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          profile_id: string
          token?: string
        }
        Update: {
          created_at?: string
          profile_id?: string
          token?: string
        }
        Relationships: [
          {
            foreignKeyName: "calendar_tokens_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: true
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      group_invites: {
        Row: {
          created_at: string
          group_id: string
          id: string
          invited_by: string | null
          profile_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          group_id: string
          id?: string
          invited_by?: string | null
          profile_id: string
        }
        Update: {
          created_at?: string
          group_id?: string
          id?: string
          invited_by?: string | null
          profile_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "group_invites_group_id_fkey"
            columns: ["group_id"]
            isOneToOne: false
            referencedRelation: "groups"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "group_invites_invited_by_fkey"
            columns: ["invited_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "group_invites_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      group_members: {
        Row: {
          created_at: string
          group_id: string
          profile_id: string
          role: Database["public"]["Enums"]["member_role"]
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          group_id: string
          profile_id: string
          role?: Database["public"]["Enums"]["member_role"]
        }
        Update: {
          created_at?: string
          group_id?: string
          profile_id?: string
          role?: Database["public"]["Enums"]["member_role"]
        }
        Relationships: [
          {
            foreignKeyName: "group_members_group_id_fkey"
            columns: ["group_id"]
            isOneToOne: false
            referencedRelation: "groups"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "group_members_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      groups: {
        Row: {
          admins_auto_host: boolean
          contacts_visible_to_members: boolean
          created_at: string
          created_by: string | null
          free_seat_joining: Database["public"]["Enums"]["group_permission"]
          id: string
          name: string
          session_creation: Database["public"]["Enums"]["group_permission"]
          swap_policy: Database["public"]["Enums"]["swap_policy"]
          ticket_adding: Database["public"]["Enums"]["group_permission"]
        }
        ComputedFields: never
        Insert: {
          admins_auto_host?: boolean
          contacts_visible_to_members?: boolean
          created_at?: string
          created_by?: string | null
          free_seat_joining?: Database["public"]["Enums"]["group_permission"]
          id?: string
          name: string
          session_creation?: Database["public"]["Enums"]["group_permission"]
          swap_policy?: Database["public"]["Enums"]["swap_policy"]
          ticket_adding?: Database["public"]["Enums"]["group_permission"]
        }
        Update: {
          admins_auto_host?: boolean
          contacts_visible_to_members?: boolean
          created_at?: string
          created_by?: string | null
          free_seat_joining?: Database["public"]["Enums"]["group_permission"]
          id?: string
          name?: string
          session_creation?: Database["public"]["Enums"]["group_permission"]
          swap_policy?: Database["public"]["Enums"]["swap_policy"]
          ticket_adding?: Database["public"]["Enums"]["group_permission"]
        }
        Relationships: [
          {
            foreignKeyName: "groups_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      notifications: {
        Row: {
          created_at: string
          data: NonNullable<Json>
          dedupe: string | null
          id: number
          kind: string
          profile_id: string
          sent_at: string | null
          session_id: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          data?: NonNullable<Json>
          dedupe?: string | null
          id?: never
          kind: string
          profile_id: string
          sent_at?: string | null
          session_id?: string | null
        }
        Update: {
          created_at?: string
          data?: NonNullable<Json>
          dedupe?: string | null
          id?: never
          kind?: string
          profile_id?: string
          sent_at?: string | null
          session_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "notifications_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "notifications_session_id_fkey"
            columns: ["session_id"]
            isOneToOne: false
            referencedRelation: "sessions"
            referencedColumns: ["id"]
          },
        ]
      }
      payment_settings: {
        Row: {
          mbway_phone: string | null
          profile_id: string
          revolut_username: string | null
        }
        ComputedFields: never
        Insert: {
          mbway_phone?: string | null
          profile_id: string
          revolut_username?: string | null
        }
        Update: {
          mbway_phone?: string | null
          profile_id?: string
          revolut_username?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "payment_settings_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: true
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      profile_emails: {
        Row: {
          added_by: string | null
          created_at: string
          email: string
          id: string
          pending: boolean
          profile_id: string
          shared_with: string[]
          verified: boolean
        }
        ComputedFields: never
        Insert: {
          added_by?: string | null
          created_at?: string
          email: string
          id?: string
          pending?: boolean
          profile_id: string
          shared_with?: string[]
          verified?: boolean
        }
        Update: {
          added_by?: string | null
          created_at?: string
          email?: string
          id?: string
          pending?: boolean
          profile_id?: string
          shared_with?: string[]
          verified?: boolean
        }
        Relationships: [
          {
            foreignKeyName: "profile_emails_added_by_fkey"
            columns: ["added_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "profile_emails_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      profile_logins: {
        Row: {
          created_at: string
          profile_id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          profile_id: string
          user_id: string
        }
        Update: {
          created_at?: string
          profile_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "profile_logins_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      profile_nicknames: {
        Row: {
          created_at: string
          group_id: string | null
          id: string
          nickname: string
          profile_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          group_id?: string | null
          id?: string
          nickname: string
          profile_id: string
        }
        Update: {
          created_at?: string
          group_id?: string | null
          id?: string
          nickname?: string
          profile_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "profile_nicknames_group_id_fkey"
            columns: ["group_id"]
            isOneToOne: false
            referencedRelation: "groups"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "profile_nicknames_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      profile_phones: {
        Row: {
          created_at: string
          id: string
          phone: string
          profile_id: string
          shared_with: string[]
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          phone: string
          profile_id: string
          shared_with?: string[]
        }
        Update: {
          created_at?: string
          id?: string
          phone?: string
          profile_id?: string
          shared_with?: string[]
        }
        Relationships: [
          {
            foreignKeyName: "profile_phones_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      profiles: {
        Row: {
          created_at: string
          created_by: string | null
          display_name: string | null
          first_name: string
          id: string
          is_guest: boolean
          last_name: string
          locale: string
          reminder_minutes: number
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          display_name?: string | null
          first_name: string
          id?: string
          is_guest?: boolean
          last_name: string
          locale?: string
          reminder_minutes?: number
        }
        Update: {
          created_at?: string
          created_by?: string | null
          display_name?: string | null
          first_name?: string
          id?: string
          is_guest?: boolean
          last_name?: string
          locale?: string
          reminder_minutes?: number
        }
        Relationships: [
          {
            foreignKeyName: "profiles_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      push_subscriptions: {
        Row: {
          auth: string
          created_at: string
          endpoint: string
          id: string
          p256dh: string
          profile_id: string
        }
        ComputedFields: never
        Insert: {
          auth: string
          created_at?: string
          endpoint: string
          id?: string
          p256dh: string
          profile_id: string
        }
        Update: {
          auth?: string
          created_at?: string
          endpoint?: string
          id?: string
          p256dh?: string
          profile_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "push_subscriptions_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      removal_request_groups: {
        Row: {
          decided_at: string | null
          decided_by: string | null
          group_id: string
          request_id: string
          status: string
        }
        ComputedFields: never
        Insert: {
          decided_at?: string | null
          decided_by?: string | null
          group_id: string
          request_id: string
          status?: string
        }
        Update: {
          decided_at?: string | null
          decided_by?: string | null
          group_id?: string
          request_id?: string
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "removal_request_groups_decided_by_fkey"
            columns: ["decided_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "removal_request_groups_group_id_fkey"
            columns: ["group_id"]
            isOneToOne: false
            referencedRelation: "groups"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "removal_request_groups_request_id_fkey"
            columns: ["request_id"]
            isOneToOne: false
            referencedRelation: "removal_requests"
            referencedColumns: ["id"]
          },
        ]
      }
      removal_requests: {
        Row: {
          closed_at: string | null
          created_at: string
          id: string
          item_group_id: string | null
          item_id: string
          kind: string
          profile_id: string
          remove_item: boolean
          status: string
          value: string
        }
        ComputedFields: never
        Insert: {
          closed_at?: string | null
          created_at?: string
          id?: string
          item_group_id?: string | null
          item_id: string
          kind: string
          profile_id: string
          remove_item: boolean
          status?: string
          value: string
        }
        Update: {
          closed_at?: string | null
          created_at?: string
          id?: string
          item_group_id?: string | null
          item_id?: string
          kind?: string
          profile_id?: string
          remove_item?: boolean
          status?: string
          value?: string
        }
        Relationships: [
          {
            foreignKeyName: "removal_requests_item_group_id_fkey"
            columns: ["item_group_id"]
            isOneToOne: false
            referencedRelation: "groups"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "removal_requests_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      removed_logins: {
        Row: {
          removed_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          removed_at?: string
          user_id: string
        }
        Update: {
          removed_at?: string
          user_id?: string
        }
        Relationships: []
      }
      session_groups: {
        Row: {
          group_id: string
          session_id: string
        }
        ComputedFields: never
        Insert: {
          group_id: string
          session_id: string
        }
        Update: {
          group_id?: string
          session_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "session_groups_group_id_fkey"
            columns: ["group_id"]
            isOneToOne: false
            referencedRelation: "groups"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "session_groups_session_id_fkey"
            columns: ["session_id"]
            isOneToOne: false
            referencedRelation: "sessions"
            referencedColumns: ["id"]
          },
        ]
      }
      session_hosts: {
        Row: {
          created_at: string
          profile_id: string
          session_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          profile_id: string
          session_id: string
        }
        Update: {
          created_at?: string
          profile_id?: string
          session_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "session_hosts_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "session_hosts_session_id_fkey"
            columns: ["session_id"]
            isOneToOne: false
            referencedRelation: "sessions"
            referencedColumns: ["id"]
          },
        ]
      }
      session_lists: {
        Row: {
          created_at: string
          id: string
          is_main: boolean
          owner_profile_id: string | null
          raw_text: string
          session_id: string
          ticket_access: Database["public"]["Enums"]["ticket_access"]
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          is_main?: boolean
          owner_profile_id?: string | null
          raw_text?: string
          session_id: string
          ticket_access?: Database["public"]["Enums"]["ticket_access"]
          updated_at?: string
        }
        Update: {
          created_at?: string
          id?: string
          is_main?: boolean
          owner_profile_id?: string | null
          raw_text?: string
          session_id?: string
          ticket_access?: Database["public"]["Enums"]["ticket_access"]
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "session_lists_owner_profile_id_fkey"
            columns: ["owner_profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "session_lists_session_id_fkey"
            columns: ["session_id"]
            isOneToOne: false
            referencedRelation: "sessions"
            referencedColumns: ["id"]
          },
        ]
      }
      sessions: {
        Row: {
          attendee_visibility: Database["public"]["Enums"]["visibility_level"]
          cinema: string
          contacts_visible_to_attendees: boolean
          created_at: string
          created_by: string | null
          ends_at: string | null
          files_deleted_at: string | null
          film_format: string | null
          film_title: string
          group_visibility: Database["public"]["Enums"]["visibility_level"]
          id: string
          keep_files: boolean
          nos_url: string | null
          poster_url: string | null
          public_visibility: Database["public"]["Enums"]["visibility_level"]
          room: string | null
          starts_at: string
        }
        ComputedFields: never
        Insert: {
          attendee_visibility?: Database["public"]["Enums"]["visibility_level"]
          cinema: string
          contacts_visible_to_attendees?: boolean
          created_at?: string
          created_by?: string | null
          ends_at?: string | null
          files_deleted_at?: string | null
          film_format?: string | null
          film_title: string
          group_visibility?: Database["public"]["Enums"]["visibility_level"]
          id?: string
          keep_files?: boolean
          nos_url?: string | null
          poster_url?: string | null
          public_visibility?: Database["public"]["Enums"]["visibility_level"]
          room?: string | null
          starts_at: string
        }
        Update: {
          attendee_visibility?: Database["public"]["Enums"]["visibility_level"]
          cinema?: string
          contacts_visible_to_attendees?: boolean
          created_at?: string
          created_by?: string | null
          ends_at?: string | null
          files_deleted_at?: string | null
          film_format?: string | null
          film_title?: string
          group_visibility?: Database["public"]["Enums"]["visibility_level"]
          id?: string
          keep_files?: boolean
          nos_url?: string | null
          poster_url?: string | null
          public_visibility?: Database["public"]["Enums"]["visibility_level"]
          room?: string | null
          starts_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "sessions_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      site_admins: {
        Row: {
          created_at: string
          profile_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          profile_id: string
        }
        Update: {
          created_at?: string
          profile_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "site_admins_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: true
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      source_files: {
        Row: {
          created_at: string
          gmail_message_id: string | null
          id: string
          origin: Database["public"]["Enums"]["file_origin"]
          session_id: string
          sha256: string
          storage_path: string
          uploaded_by: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          gmail_message_id?: string | null
          id?: string
          origin?: Database["public"]["Enums"]["file_origin"]
          session_id: string
          sha256: string
          storage_path: string
          uploaded_by?: string | null
        }
        Update: {
          created_at?: string
          gmail_message_id?: string | null
          id?: string
          origin?: Database["public"]["Enums"]["file_origin"]
          session_id?: string
          sha256?: string
          storage_path?: string
          uploaded_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "source_files_session_id_fkey"
            columns: ["session_id"]
            isOneToOne: false
            referencedRelation: "sessions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "source_files_uploaded_by_fkey"
            columns: ["uploaded_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      swap_requests: {
        Row: {
          created_at: string
          decided_at: string | null
          decided_by: string | null
          from_attendee: string
          from_ticket: string
          id: string
          policy: Database["public"]["Enums"]["swap_policy"]
          session_id: string
          status: string
          to_attendee: string
          to_ticket: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          decided_at?: string | null
          decided_by?: string | null
          from_attendee: string
          from_ticket: string
          id?: string
          policy: Database["public"]["Enums"]["swap_policy"]
          session_id: string
          status?: string
          to_attendee: string
          to_ticket: string
        }
        Update: {
          created_at?: string
          decided_at?: string | null
          decided_by?: string | null
          from_attendee?: string
          from_ticket?: string
          id?: string
          policy?: Database["public"]["Enums"]["swap_policy"]
          session_id?: string
          status?: string
          to_attendee?: string
          to_ticket?: string
        }
        Relationships: [
          {
            foreignKeyName: "swap_requests_decided_by_fkey"
            columns: ["decided_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "swap_requests_from_attendee_fkey"
            columns: ["from_attendee"]
            isOneToOne: false
            referencedRelation: "attendees"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "swap_requests_from_ticket_fkey"
            columns: ["from_ticket"]
            isOneToOne: false
            referencedRelation: "tickets"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "swap_requests_session_id_fkey"
            columns: ["session_id"]
            isOneToOne: false
            referencedRelation: "sessions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "swap_requests_to_attendee_fkey"
            columns: ["to_attendee"]
            isOneToOne: false
            referencedRelation: "attendees"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "swap_requests_to_ticket_fkey"
            columns: ["to_ticket"]
            isOneToOne: false
            referencedRelation: "tickets"
            referencedColumns: ["id"]
          },
        ]
      }
      ticket_grants: {
        Row: {
          attendee_id: string
          ticket_id: string
        }
        ComputedFields: never
        Insert: {
          attendee_id: string
          ticket_id: string
        }
        Update: {
          attendee_id?: string
          ticket_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "ticket_grants_attendee_id_fkey"
            columns: ["attendee_id"]
            isOneToOne: false
            referencedRelation: "attendees"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ticket_grants_ticket_id_fkey"
            columns: ["ticket_id"]
            isOneToOne: false
            referencedRelation: "tickets"
            referencedColumns: ["id"]
          },
        ]
      }
      ticket_prices: {
        Row: {
          price_cents: number
          ticket_id: string
        }
        ComputedFields: never
        Insert: {
          price_cents: number
          ticket_id: string
        }
        Update: {
          price_cents?: number
          ticket_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "ticket_prices_ticket_id_fkey"
            columns: ["ticket_id"]
            isOneToOne: true
            referencedRelation: "tickets"
            referencedColumns: ["id"]
          },
        ]
      }
      tickets: {
        Row: {
          assigned_at: string | null
          attendee_id: string | null
          buyer_id: string | null
          created_at: string
          crop_top: number
          id: string
          list_id: string
          nos_uuid: string | null
          page: number
          pdf_path: string | null
          png_path: string | null
          seat_number: number
          seat_row: string
          session_id: string
          source_file_id: string | null
          ticket_type: string | null
        }
        ComputedFields: never
        Insert: {
          assigned_at?: string | null
          attendee_id?: string | null
          buyer_id?: string | null
          created_at?: string
          crop_top: number
          id?: string
          list_id: string
          nos_uuid?: string | null
          page?: number
          pdf_path?: string | null
          png_path?: string | null
          seat_number: number
          seat_row: string
          session_id: string
          source_file_id?: string | null
          ticket_type?: string | null
        }
        Update: {
          assigned_at?: string | null
          attendee_id?: string | null
          buyer_id?: string | null
          created_at?: string
          crop_top?: number
          id?: string
          list_id?: string
          nos_uuid?: string | null
          page?: number
          pdf_path?: string | null
          png_path?: string | null
          seat_number?: number
          seat_row?: string
          session_id?: string
          source_file_id?: string | null
          ticket_type?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "tickets_attendee_id_fkey"
            columns: ["attendee_id"]
            isOneToOne: true
            referencedRelation: "attendees"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tickets_buyer_id_fkey"
            columns: ["buyer_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tickets_list_id_fkey"
            columns: ["list_id"]
            isOneToOne: false
            referencedRelation: "session_lists"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tickets_session_id_fkey"
            columns: ["session_id"]
            isOneToOne: false
            referencedRelation: "sessions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tickets_source_file_id_fkey"
            columns: ["source_file_id"]
            isOneToOne: false
            referencedRelation: "source_files"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      accessible_tickets: {
        Args: { p_session_id: string }
        Returns: {
          attendee_id: string
          mine: boolean
          pdf_path: string
          png_path: string
          seat_number: number
          seat_row: string
          ticket_id: string
          ticket_type: string
        }[]
      }
      add_session_tickets: {
        Args: { p_files: Json; p_session_id: string; p_tickets: Json }
        Returns: Json
      }
      admin_add_contact: {
        Args: {
          p_group_id?: string
          p_kind: string
          p_profile_id: string
          p_value: string
        }
        Returns: undefined
      }
      cancel_removal: { Args: { p_request_id: string }; Returns: undefined }
      cancel_swap: { Args: { p_id: string }; Returns: undefined }
      check_in: {
        Args: {
          p_arrived?: boolean
          p_attendee_id?: string
          p_session_id: string
        }
        Returns: undefined
      }
      create_group: { Args: { p_name: string }; Returns: string }
      create_session: {
        Args: { p_group_ids: string[]; p_session: Json }
        Returns: string
      }
      decide_removal: {
        Args: {
          p_approve: boolean
          p_group_ids: string[]
          p_request_id: string
        }
        Returns: undefined
      }
      decide_swap: {
        Args: { p_approve: boolean; p_id: string }
        Returns: string
      }
      display_names: {
        Args: { p_profile_ids: string[] }
        Returns: {
          name: string
          profile_id: string
        }[]
      }
      find_tickets: {
        Args: { p_uuids: string[] }
        Returns: {
          nos_uuid: string
          session_id: string
        }[]
      }
      group_invites_of: {
        Args: { p_group_id: string }
        Returns: {
          created_at: string
          id: string
          name: string
          profile_id: string
        }[]
      }
      import_people: {
        Args: { p_group_ids: string[]; p_rows: Json }
        Returns: Json
      }
      imported_gmail_messages: { Args: { p_ids: string[] }; Returns: string[] }
      is_host: { Args: { p_session_id: string }; Returns: boolean }
      make_profile_real: {
        Args: { p_first: string; p_last: string; p_profile_id: string }
        Returns: undefined
      }
      mark_session_files_gone: {
        Args: { p_session_id: string }
        Returns: undefined
      }
      merge_conflicts: {
        Args: { p_from: string; p_into: string }
        Returns: {
          film_title: string
          guest_seat: string
          session_id: string
          starts_at: string
        }[]
      }
      merge_profiles: {
        Args: { p_from: string; p_into: string }
        Returns: number
      }
      money_rows: {
        Args: { p_session_ids?: string[] }
        Returns: {
          attendee_id: string
          buyer_id: string
          buyer_name: string
          paid: boolean
          person_name: string
          price_cents: number
          profile_id: string
          session_id: string
          ticket_id: string
          ticket_type: string
        }[]
      }
      my_admin_groups: {
        Args: Record<PropertyKey, never>
        Returns: {
          admins_auto_host: boolean
          contacts_visible_to_members: boolean
          created_at: string
          created_by: string | null
          free_seat_joining: Database["public"]["Enums"]["group_permission"]
          id: string
          name: string
          session_creation: Database["public"]["Enums"]["group_permission"]
          swap_policy: Database["public"]["Enums"]["swap_policy"]
          ticket_adding: Database["public"]["Enums"]["group_permission"]
        }[]
        SetofOptions: {
          from: "*"
          to: "groups"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      my_calendar_token: { Args: Record<PropertyKey, never>; Returns: string }
      my_group_invites: {
        Args: Record<PropertyKey, never>
        Returns: {
          created_at: string
          group_id: string
          group_name: string
          id: string
          invited_by_name: string
        }[]
      }
      my_hosted_sessions: {
        Args: Record<PropertyKey, never>
        Returns: string[]
      }
      my_seats: {
        Args: { p_session_ids: string[] }
        Returns: {
          pdf_path: string
          png_path: string
          seat_number: number
          seat_row: string
          session_id: string
          ticket_id: string
          ticket_type: string
        }[]
      }
      my_session_groups: {
        Args: Record<PropertyKey, never>
        Returns: {
          admins_auto_host: boolean
          contacts_visible_to_members: boolean
          created_at: string
          created_by: string | null
          free_seat_joining: Database["public"]["Enums"]["group_permission"]
          id: string
          name: string
          session_creation: Database["public"]["Enums"]["group_permission"]
          swap_policy: Database["public"]["Enums"]["swap_policy"]
          ticket_adding: Database["public"]["Enums"]["group_permission"]
        }[]
        SetofOptions: {
          from: "*"
          to: "groups"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      my_sessions: { Args: Record<PropertyKey, never>; Returns: string[] }
      payment_details: {
        Args: { p_profile_ids: string[] }
        Returns: {
          mbway_phone: string
          profile_id: string
          revolut_username: string
        }[]
      }
      profile_has_login: { Args: { p_profile_id: string }; Returns: boolean }
      request_removal: { Args: { p_id: string; p_kind: string }; Returns: Json }
      request_swap: {
        Args: { p_my_ticket: string; p_their_ticket: string }
        Returns: string
      }
      reset_calendar_token: {
        Args: Record<PropertyKey, never>
        Returns: string
      }
      respond_group_invite: {
        Args: { p_accept: boolean; p_id: string }
        Returns: string
      }
      respond_swap: {
        Args: { p_accept: boolean; p_id: string }
        Returns: string
      }
      review_email: {
        Args: { p_approve: boolean; p_email_id: string }
        Returns: undefined
      }
      save_push_subscription: {
        Args: { p_auth: string; p_endpoint: string; p_p256dh: string }
        Returns: undefined
      }
      save_session_list: {
        Args: { p_entries: Json; p_session_id: string }
        Returns: Json
      }
      set_contact_sharing: {
        Args: { p_group_ids: string[]; p_id: string; p_kind: string }
        Returns: string[]
      }
      set_display_name: {
        Args: { p_name: string; p_profile_id: string }
        Returns: undefined
      }
      set_my_locale: { Args: { p_locale: string }; Returns: undefined }
      set_paid: {
        Args: { p_attendee_ids: string[]; p_paid: boolean }
        Returns: number
      }
      set_payment_details: {
        Args: { p_mbway: string; p_revolut: string }
        Returns: undefined
      }
      set_reminder_minutes: { Args: { p_minutes: number }; Returns: undefined }
      set_session_group: {
        Args: { p_group_id: string; p_linked: boolean; p_session_id: string }
        Returns: undefined
      }
      swap_seats: {
        Args: { p_ticket_a: string; p_ticket_b: string }
        Returns: undefined
      }
      unshare_contact: {
        Args: { p_group_id: string; p_id: string; p_kind: string }
        Returns: undefined
      }
    }
    Enums: {
      access_action:
        | "view"
        | "download_png"
        | "download_pdf"
        | "copy"
        | "share"
        | "offline"
      file_origin: "upload" | "gmail"
      group_permission: "nobody" | "admins" | "members"
      match_status: "matched" | "ambiguous" | "unmatched" | "guest"
      member_role: "member" | "admin"
      swap_policy: "both_or_admin" | "both" | "admin"
      ticket_access: "all" | "own" | "own_plus"
      visibility_level: "none" | "session" | "seats" | "full"
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  graphql_public: {
    Enums: {},
  },
  public: {
    Enums: {
      access_action: [
        "view",
        "download_png",
        "download_pdf",
        "copy",
        "share",
        "offline",
      ],
      file_origin: ["upload", "gmail"],
      group_permission: ["nobody", "admins", "members"],
      match_status: ["matched", "ambiguous", "unmatched", "guest"],
      member_role: ["member", "admin"],
      swap_policy: ["both_or_admin", "both", "admin"],
      ticket_access: ["all", "own", "own_plus"],
      visibility_level: ["none", "session", "seats", "full"],
    },
  },
} as const
