export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[]

type SongRequestRow = {
  id: string
  user_id: string | null
  title: string
  author: string
  audio_url: string | null
  audio_path: string
  cover_path: string
  status: string
  created_at: string
  draft_expires_at: string
  submitted_at: string | null
  reviewed_at: string | null
  reviewed_by: string | null
  published_song_id: number | null
  published_upload_id: string | null
  published_at: string | null
  media_deleted_at: string | null
  cleanup_attempted_at: string | null
}

type SongRequestQuotaRow = {
  user_id: string
  month_start: string
  used: number
  last_reset_at: string | null
  last_reset_by: string | null
}

type SongRequestAllowance = { user_id: string; remaining: number; resets_at: string; last_reset_at: string | null }

// A type alias, not an interface: postgrest-js constrains its schema generic to an index-signature
// shape, and an interface never satisfies that, so every Row/Insert quietly resolved to never and
// each .insert()/.update() call was an error. See 23_store's app/ts/types_db.ts, same shape.
export type Database = {
  // Read by @supabase/postgrest-js to pick its query-builder types. Without it every Row and Insert
  // resolves to never and each .insert()/.update() call is an error - see 23_store's app/ts/types_db.ts.
  __InternalSupabase: {
    PostgrestVersion: "12"
  }
  public: {
    Tables: {
      "19_playlist_commerce": {
        Row: { playlist_id: string; price_cents: number; youtube_url: string; sales_enabled: boolean }
        Insert: { playlist_id: string; price_cents?: number; youtube_url: string; sales_enabled?: boolean }
        Update: { price_cents?: number; youtube_url?: string; sales_enabled?: boolean }
        Relationships: []
      }
      "19_song_access": {
        Row: { playlist_id: string; song_id: number; is_paid: boolean; requires_login: boolean }
        Insert: { playlist_id: string; song_id: number; is_paid: boolean; requires_login?: boolean }
        Update: { is_paid?: boolean; requires_login?: boolean }
        Relationships: []
      }
      "19_playlist_orders": {
        Row: { id: string; user_id: string; playlist_id: string; playlist_title: string; playlist_slug: string; price_cents: number; currency: string; status: string; stripe_session_id: string | null; stripe_payment_intent_id: string | null; created_at: string; paid_at: string | null }
        Insert: { id?: string; user_id: string; playlist_id: string; playlist_title: string; playlist_slug: string; price_cents: number; currency?: string; status?: string; stripe_session_id?: string | null; stripe_payment_intent_id?: string | null; created_at?: string; paid_at?: string | null }
        Update: { status?: string; stripe_session_id?: string | null; stripe_payment_intent_id?: string | null; paid_at?: string | null }
        Relationships: []
      }
      "19_customers": {
        Row: { id: string; stripe_customer_id: string | null }
        Insert: { id: string; stripe_customer_id?: string | null }
        Update: { id?: string; stripe_customer_id?: string | null }
        Relationships: []
      }
      utm_stats: {
        Row: {
          id: string
          created_at: string
          user_id: string
          source: string | null
          medium: string | null
          campaign: string | null
          url: string | null
          user_agent: string | null
        }
        Insert: {
          id?: string
          created_at?: string
          user_id: string
          source?: string | null
          medium?: string | null
          campaign?: string | null
          url?: string | null
          user_agent?: string | null
        }
        Update: {
          id?: string
          created_at?: string
          user_id?: string
          source?: string | null
          medium?: string | null
          campaign?: string | null
          url?: string | null
          user_agent?: string | null
        }
        Relationships: []
      }
      "19_liked_songs": {
        Row: { created_at: string; song_id: number; user_id: string }
        Insert: { created_at?: string; song_id: number; user_id: string }
        Update: { created_at?: string; song_id?: number; user_id?: string }
        Relationships: []
      }
      "19_playlist_songs": {
        Row: { created_at: string; playlist_id: string; position: number; song_id: number }
        Insert: { created_at?: string; playlist_id: string; position: number; song_id: number }
        Update: { created_at?: string; playlist_id?: string; position?: number; song_id?: number }
        Relationships: []
      }
      "19_playlists": {
        Row: {
          created_at: string
          description: string | null
          id: string
          slug: string
          title: string
          updated_at: string
          user_id: string
          visibility: Database["public"]["Enums"]["playlist_visibility"]
          cover_image_path: string | null
        }
        Insert: {
          created_at?: string
          description?: string | null
          id?: string
          slug: string
          title: string
          updated_at?: string
          user_id: string
          visibility?: Database["public"]["Enums"]["playlist_visibility"]
          cover_image_path?: string | null
        }
        Update: {
          created_at?: string
          description?: string | null
          id?: string
          slug?: string
          title?: string
          updated_at?: string
          user_id?: string
          visibility?: Database["public"]["Enums"]["playlist_visibility"]
          cover_image_path?: string | null
        }
        Relationships: []
      }
      "19_prices": {
        Row: {
          active: boolean | null
          currency: string | null
          description: string | null
          id: string
          interval: Database["public"]["Enums"]["pricing_plan_interval"] | null
          interval_count: number | null
          metadata: Json | null
          product_id: string | null
          trial_period_days: number | null
          type: Database["public"]["Enums"]["pricing_type"] | null
          unit_amount: number | null
        }
        Insert: {
          active?: boolean | null
          currency?: string | null
          description?: string | null
          id: string
          interval?: Database["public"]["Enums"]["pricing_plan_interval"] | null
          interval_count?: number | null
          metadata?: Json | null
          product_id?: string | null
          trial_period_days?: number | null
          type?: Database["public"]["Enums"]["pricing_type"] | null
          unit_amount?: number | null
        }
        Update: {
          active?: boolean | null
          currency?: string | null
          description?: string | null
          id?: string
          interval?: Database["public"]["Enums"]["pricing_plan_interval"] | null
          interval_count?: number | null
          metadata?: Json | null
          product_id?: string | null
          trial_period_days?: number | null
          type?: Database["public"]["Enums"]["pricing_type"] | null
          unit_amount?: number | null
        }
        Relationships: []
      }
      "19_products": {
        Row: { active: boolean | null; description: string | null; id: string; image: string | null; metadata: Json | null; name: string | null }
        Insert: { active?: boolean | null; description?: string | null; id: string; image?: string | null; metadata?: Json | null; name?: string | null }
        Update: { active?: boolean | null; description?: string | null; id?: string; image?: string | null; metadata?: Json | null; name?: string | null }
        Relationships: []
      }
      "19_song_suggestions": {
        Row: {
          id: number
          created_at: string
          song_id: number
          user_id: string
          title: string | null
          author: string | null
          tags: string[] | null
          status: string
          reviewed_at: string | null
        }
        Insert: {
          id?: number
          created_at?: string
          song_id: number
          user_id: string
          title?: string | null
          author?: string | null
          tags?: string[] | null
          status?: string
          reviewed_at?: string | null
        }
        Update: {
          id?: number
          created_at?: string
          song_id?: number
          user_id?: string
          title?: string | null
          author?: string | null
          tags?: string[] | null
          status?: string
          reviewed_at?: string | null
        }
        Relationships: []
      }
      "19_song_requests": {
        Row: SongRequestRow
        Insert: Pick<SongRequestRow, "id" | "title" | "author" | "audio_path" | "cover_path"> & Partial<SongRequestRow>
        Update: Partial<SongRequestRow>
        Relationships: []
      }
      "19_song_request_quotas": {
        Row: SongRequestQuotaRow
        Insert: Pick<SongRequestQuotaRow, "user_id" | "month_start"> & Partial<SongRequestQuotaRow>
        Update: Partial<SongRequestQuotaRow>
        Relationships: []
      }
      "19_songs": {
        Row: { author: string | null; created_at: string; id: number; image_path: string | null; size_bytes: number | null; song_path: string | null; title: string | null; user_id: string | null; tags: string[] }
        Insert: { author?: string | null; created_at?: string; id?: number; image_path?: string | null; size_bytes?: number | null; song_path?: string | null; title?: string | null; user_id?: string | null; tags?: string[] }
        Update: { author?: string | null; created_at?: string; id?: number; image_path?: string | null; size_bytes?: number | null; song_path?: string | null; title?: string | null; user_id?: string | null; tags?: string[] }
        Relationships: []
      }
      "19_subscriptions": {
        Row: {
          cancel_at: string | null
          cancel_at_period_end: boolean | null
          canceled_at: string | null
          created: string
          current_period_end: string
          current_period_start: string
          ended_at: string | null
          id: string
          metadata: Json | null
          price_id: string | null
          quantity: number | null
          status: Database["public"]["Enums"]["subscription_status"] | null
          trial_end: string | null
          trial_start: string | null
          user_id: string
        }
        Insert: {
          cancel_at?: string | null
          cancel_at_period_end?: boolean | null
          canceled_at?: string | null
          created?: string
          current_period_end?: string
          current_period_start?: string
          ended_at?: string | null
          id: string
          metadata?: Json | null
          price_id?: string | null
          quantity?: number | null
          status?: Database["public"]["Enums"]["subscription_status"] | null
          trial_end?: string | null
          trial_start?: string | null
          user_id: string
        }
        Update: {
          cancel_at?: string | null
          cancel_at_period_end?: boolean | null
          canceled_at?: string | null
          created?: string
          current_period_end?: string
          current_period_start?: string
          ended_at?: string | null
          id?: string
          metadata?: Json | null
          price_id?: string | null
          quantity?: number | null
          status?: Database["public"]["Enums"]["subscription_status"] | null
          trial_end?: string | null
          trial_start?: string | null
          user_id?: string
        }
        Relationships: []
      }
      song_plays: {
        Row: { id: number; created_at: string; song_id: number; user_id: string }
        Insert: { id?: number; created_at?: string; song_id: number; user_id: string }
        Update: { id?: number; created_at?: string; song_id?: number; user_id?: string }
        Relationships: []
      }
      "19_users": {
        Row: {
          avatar_url: string | null
          billing_address: Json | null
          full_name: string | null
          id: string
          payment_method: Json | null
        }
        Insert: {
          avatar_url?: string | null
          billing_address?: Json | null
          full_name?: string | null
          id: string
          payment_method?: Json | null
        }
        Update: {
          avatar_url?: string | null
          billing_address?: Json | null
          full_name?: string | null
          id?: string
          payment_method?: Json | null
        }
        Relationships: []
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      valid_music_song_tags: { Args: { song_tags: string[] }; Returns: boolean }
      resolve_song_access: {
        Args: { p_song_ids: number[]; p_user_id: string | null; p_admin_ids: string[]; p_playlist_id: string | null }
        Returns: { song_id: number; is_paid: boolean; requires_login: boolean; login_restricted: boolean; login_required: boolean; can_play: boolean; unlock_slug: string | null }[]
      }
      list_playable_song_files: {
        Args: { p_user_id: string | null; p_admin_ids: string[]; p_after: number }
        Returns: { id: number; title: string | null; song_path: string }[]
      }
      create_library_playlist: {
        Args: { p_user_id: string; p_slug: string; p_title: string; p_description: string | null; p_visibility: Database["public"]["Enums"]["playlist_visibility"]; p_price_cents: number; p_youtube_url: string }
        Returns: string
      }
      owned_backup_paths: { Args: { p_user_id: string; p_bucket: string; p_paths: string[] }; Returns: string[] }
      library_storage_owners: { Args: { p_bucket: string; p_path: string }; Returns: string[] }
      restore_library_owner_rows: { Args: { p_user_id: string; p_table: string; p_rows: Json }; Returns: number }
      get_song_request_quotas: {
        Args: { p_user_ids: string[] }
        Returns: SongRequestAllowance[]
      }
      get_song_request_draft: {
        Args: { p_user_id: string }
        Returns: (Pick<SongRequestRow, "id" | "title" | "author" | "audio_url" | "audio_path" | "cover_path"> & {
          audio_uploaded: boolean
          cover_uploaded: boolean
        })[]
      }
      begin_song_request: {
        Args: { p_user_id: string; p_id: string; p_title: string; p_author: string; p_audio_url: string | null; p_audio_extension: string; p_cover_extension: string }
        Returns: string
      }
      submit_song_request: { Args: { p_user_id: string; p_id: string }; Returns: string }
      reset_song_request_quota: {
        Args: { p_user_id: string; p_admin_id: string; p_resets_at: string; p_last_reset_at: string | null }
        Returns: boolean
      }
      review_song_request: {
        Args: { p_id: string; p_reviewer: string; p_approve: boolean }
        Returns: (Omit<SongRequestAllowance, "user_id"> & { user_id: string | null })[]
      }
      reset_song_request_allowance: {
        Args: { p_id: string; p_admin_id: string; p_resets_at: string; p_last_reset_at: string | null }
        Returns: SongRequestAllowance[]
      }
      claim_song_request_cleanup: {
        Args: { p_id?: string }
        Returns: Pick<SongRequestRow, "id" | "audio_path" | "cover_path">[]
      }
      publish_requested_song: {
        Args: {
          p_id: string; p_admin_id: string; p_playlist_id: string; p_upload_id: string; p_title: string; p_author: string
          p_song_path: string; p_image_path: string; p_size_bytes: number; p_tags: string[]; p_is_paid: boolean; p_requires_login: boolean
          p_replace_song_id: number | null; p_previous_song_path: string | null
        }
        Returns: { catalog_song_id: number; used_uploaded_files: boolean }[]
      }
      search_music_songs: { Args: { p_query: string }; Returns: Database["public"]["Tables"]["19_songs"]["Row"][] }
      recommend_public_music: { Args: { p_tags: string[]; p_limit?: number }; Returns: { id: number; title: string | null; author: string | null; image_path: string | null; tags: string[]; playlist_slug: string; matched_tags: string[] }[] }
      search_public_music: { Args: { p_query: string; p_limit?: number }; Returns: { id: number; title: string | null; author: string | null; image_path: string | null; tags: string[]; playlist_slug: string; matched_tags: string[] }[] }
    }
    Enums: {
      playlist_visibility: "public" | "unlisted" | "private"
      pricing_plan_interval: "day" | "week" | "month" | "year"
      pricing_type: "one_time" | "recurring"
      subscription_status:
        | "trialing"
        | "active"
        | "canceled"
        | "incomplete"
        | "incomplete_expired"
        | "past_due"
        | "unpaid"
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}
