export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[];

export type Database = {
  public: {
    Tables: {
      confusion_flags: {
        Row: {
          created_at: string;
          participant_id: string;
          session_item_id: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          participant_id: string;
          session_item_id: string;
        };
        Update: {
          created_at?: string;
          participant_id?: string;
          session_item_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "confusion_flags_participant_id_fkey";
            columns: ["participant_id"];
            isOneToOne: false;
            referencedRelation: "participants";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "confusion_flags_session_item_id_fkey";
            columns: ["session_item_id"];
            isOneToOne: false;
            referencedRelation: "session_items";
            referencedColumns: ["id"];
          },
        ];
      };
      conversion_jobs: {
        Row: {
          attempts: number;
          created_at: string;
          created_by: string | null;
          deck_id: string;
          error: string | null;
          finished_at: string | null;
          id: string;
          insert_at_position: number | null;
          locked_at: string | null;
          mime: string | null;
          original_name: string | null;
          original_path: string;
          original_removed_at: string | null;
          page_count: number | null;
          size_bytes: number | null;
          status: string;
          workspace_id: string;
        };
        ComputedFields: never;
        Insert: {
          attempts?: number;
          created_at?: string;
          created_by?: string | null;
          deck_id: string;
          error?: string | null;
          finished_at?: string | null;
          id?: string;
          insert_at_position?: number | null;
          locked_at?: string | null;
          mime?: string | null;
          original_name?: string | null;
          original_path: string;
          original_removed_at?: string | null;
          page_count?: number | null;
          size_bytes?: number | null;
          status?: string;
          workspace_id: string;
        };
        Update: {
          attempts?: number;
          created_at?: string;
          created_by?: string | null;
          deck_id?: string;
          error?: string | null;
          finished_at?: string | null;
          id?: string;
          insert_at_position?: number | null;
          locked_at?: string | null;
          mime?: string | null;
          original_name?: string | null;
          original_path?: string;
          original_removed_at?: string | null;
          page_count?: number | null;
          size_bytes?: number | null;
          status?: string;
          workspace_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "conversion_jobs_deck_id_fkey";
            columns: ["deck_id"];
            isOneToOne: false;
            referencedRelation: "decks";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "conversion_jobs_workspace_id_fkey";
            columns: ["workspace_id"];
            isOneToOne: false;
            referencedRelation: "workspaces";
            referencedColumns: ["id"];
          },
        ];
      };
      decks: {
        Row: {
          archived_at: string | null;
          created_at: string;
          created_by: string | null;
          id: string;
          settings: NonNullable<Json>;
          title: string;
          updated_at: string;
          workspace_id: string;
        };
        ComputedFields: never;
        Insert: {
          archived_at?: string | null;
          created_at?: string;
          created_by?: string | null;
          id?: string;
          settings?: NonNullable<Json>;
          title?: string;
          updated_at?: string;
          workspace_id: string;
        };
        Update: {
          archived_at?: string | null;
          created_at?: string;
          created_by?: string | null;
          id?: string;
          settings?: NonNullable<Json>;
          title?: string;
          updated_at?: string;
          workspace_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "decks_workspace_id_fkey";
            columns: ["workspace_id"];
            isOneToOne: false;
            referencedRelation: "workspaces";
            referencedColumns: ["id"];
          },
        ];
      };
      items: {
        Row: {
          answer_key: Json | null;
          content: NonNullable<Json>;
          created_at: string;
          deck_id: string;
          extracted_text: string | null;
          height: number | null;
          id: string;
          image_path: string | null;
          position: number;
          settings: NonNullable<Json>;
          source_job_id: string | null;
          speaker_notes: string | null;
          thumb_path: string | null;
          type: string;
          width: number | null;
        };
        ComputedFields: never;
        Insert: {
          answer_key?: Json | null;
          content?: NonNullable<Json>;
          created_at?: string;
          deck_id: string;
          extracted_text?: string | null;
          height?: number | null;
          id?: string;
          image_path?: string | null;
          position: number;
          settings?: NonNullable<Json>;
          source_job_id?: string | null;
          speaker_notes?: string | null;
          thumb_path?: string | null;
          type: string;
          width?: number | null;
        };
        Update: {
          answer_key?: Json | null;
          content?: NonNullable<Json>;
          created_at?: string;
          deck_id?: string;
          extracted_text?: string | null;
          height?: number | null;
          id?: string;
          image_path?: string | null;
          position?: number;
          settings?: NonNullable<Json>;
          source_job_id?: string | null;
          speaker_notes?: string | null;
          thumb_path?: string | null;
          type?: string;
          width?: number | null;
        };
        Relationships: [
          {
            foreignKeyName: "items_deck_id_fkey";
            columns: ["deck_id"];
            isOneToOne: false;
            referencedRelation: "decks";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "items_source_job_id_fkey";
            columns: ["source_job_id"];
            isOneToOne: false;
            referencedRelation: "conversion_jobs";
            referencedColumns: ["id"];
          },
        ];
      };
      participants: {
        Row: {
          created_at: string;
          display_name: string | null;
          finished_at: string | null;
          id: string;
          joined_at: string;
          last_seen_at: string;
          paced_position: number;
          review_token_hash: string | null;
          session_id: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          display_name?: string | null;
          finished_at?: string | null;
          id?: string;
          joined_at?: string;
          last_seen_at?: string;
          paced_position?: number;
          review_token_hash?: string | null;
          session_id: string;
        };
        Update: {
          created_at?: string;
          display_name?: string | null;
          finished_at?: string | null;
          id?: string;
          joined_at?: string;
          last_seen_at?: string;
          paced_position?: number;
          review_token_hash?: string | null;
          session_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "participants_session_id_fkey";
            columns: ["session_id"];
            isOneToOne: false;
            referencedRelation: "sessions";
            referencedColumns: ["id"];
          },
        ];
      };
      profiles: {
        Row: {
          created_at: string;
          display_name: string | null;
          id: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          display_name?: string | null;
          id: string;
        };
        Update: {
          created_at?: string;
          display_name?: string | null;
          id?: string;
        };
        Relationships: [];
      };
      rate_limits: {
        Row: {
          count: number;
          key: string;
          window_start: string;
        };
        ComputedFields: never;
        Insert: {
          count?: number;
          key: string;
          window_start: string;
        };
        Update: {
          count?: number;
          key?: string;
          window_start?: string;
        };
        Relationships: [];
      };
      responses: {
        Row: {
          created_at: string;
          hidden: boolean;
          id: string;
          is_correct: boolean | null;
          participant_id: string;
          payload: NonNullable<Json>;
          session_id: string;
          session_item_id: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          hidden?: boolean;
          id?: string;
          is_correct?: boolean | null;
          participant_id: string;
          payload: NonNullable<Json>;
          session_id: string;
          session_item_id: string;
          updated_at?: string;
        };
        Update: {
          created_at?: string;
          hidden?: boolean;
          id?: string;
          is_correct?: boolean | null;
          participant_id?: string;
          payload?: NonNullable<Json>;
          session_id?: string;
          session_item_id?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "responses_participant_id_fkey";
            columns: ["participant_id"];
            isOneToOne: false;
            referencedRelation: "participants";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "responses_session_id_fkey";
            columns: ["session_id"];
            isOneToOne: false;
            referencedRelation: "sessions";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "responses_session_item_id_fkey";
            columns: ["session_item_id"];
            isOneToOne: false;
            referencedRelation: "session_items";
            referencedColumns: ["id"];
          },
        ];
      };
      session_items: {
        Row: {
          answer_key: Json | null;
          closed_at: string | null;
          content: NonNullable<Json>;
          created_at: string;
          extracted_text: string | null;
          height: number | null;
          hidden_words: string[];
          id: string;
          image_path: string | null;
          image_url: string | null;
          image_url_expires_at: string | null;
          opened_at: string | null;
          position: number;
          session_id: string;
          settings: NonNullable<Json>;
          source_item_id: string | null;
          speaker_notes: string | null;
          status: string;
          thumb_path: string | null;
          type: string;
          width: number | null;
        };
        ComputedFields: never;
        Insert: {
          answer_key?: Json | null;
          closed_at?: string | null;
          content?: NonNullable<Json>;
          created_at?: string;
          extracted_text?: string | null;
          height?: number | null;
          hidden_words?: string[];
          id?: string;
          image_path?: string | null;
          image_url?: string | null;
          image_url_expires_at?: string | null;
          opened_at?: string | null;
          position: number;
          session_id: string;
          settings?: NonNullable<Json>;
          source_item_id?: string | null;
          speaker_notes?: string | null;
          status: string;
          thumb_path?: string | null;
          type: string;
          width?: number | null;
        };
        Update: {
          answer_key?: Json | null;
          closed_at?: string | null;
          content?: NonNullable<Json>;
          created_at?: string;
          extracted_text?: string | null;
          height?: number | null;
          hidden_words?: string[];
          id?: string;
          image_path?: string | null;
          image_url?: string | null;
          image_url_expires_at?: string | null;
          opened_at?: string | null;
          position?: number;
          session_id?: string;
          settings?: NonNullable<Json>;
          source_item_id?: string | null;
          speaker_notes?: string | null;
          status?: string;
          thumb_path?: string | null;
          type?: string;
          width?: number | null;
        };
        Relationships: [
          {
            foreignKeyName: "session_items_session_id_fkey";
            columns: ["session_id"];
            isOneToOne: false;
            referencedRelation: "sessions";
            referencedColumns: ["id"];
          },
        ];
      };
      sessions: {
        Row: {
          created_at: string;
          created_by: string | null;
          current_position: number;
          deck_id: string | null;
          ended_at: string | null;
          id: string;
          identity_mode: string;
          join_code: string;
          max_position_reached: number;
          mode: string;
          participant_data_deleted_at: string | null;
          results_on_screen: boolean;
          settings: NonNullable<Json>;
          started_at: string | null;
          state_version: number;
          status: string;
          title: string | null;
          workspace_id: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          created_by?: string | null;
          current_position?: number;
          deck_id?: string | null;
          ended_at?: string | null;
          id?: string;
          identity_mode?: string;
          join_code: string;
          max_position_reached?: number;
          mode?: string;
          participant_data_deleted_at?: string | null;
          results_on_screen?: boolean;
          settings?: NonNullable<Json>;
          started_at?: string | null;
          state_version?: number;
          status?: string;
          title?: string | null;
          workspace_id: string;
        };
        Update: {
          created_at?: string;
          created_by?: string | null;
          current_position?: number;
          deck_id?: string | null;
          ended_at?: string | null;
          id?: string;
          identity_mode?: string;
          join_code?: string;
          max_position_reached?: number;
          mode?: string;
          participant_data_deleted_at?: string | null;
          results_on_screen?: boolean;
          settings?: NonNullable<Json>;
          started_at?: string | null;
          state_version?: number;
          status?: string;
          title?: string | null;
          workspace_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "sessions_deck_id_fkey";
            columns: ["deck_id"];
            isOneToOne: false;
            referencedRelation: "decks";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "sessions_workspace_id_fkey";
            columns: ["workspace_id"];
            isOneToOne: false;
            referencedRelation: "workspaces";
            referencedColumns: ["id"];
          },
        ];
      };
      usage_events: {
        Row: {
          created_at: string;
          id: string;
          kind: string;
          meta: Json | null;
          quantity: number;
          workspace_id: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          id?: string;
          kind: string;
          meta?: Json | null;
          quantity?: number;
          workspace_id: string;
        };
        Update: {
          created_at?: string;
          id?: string;
          kind?: string;
          meta?: Json | null;
          quantity?: number;
          workspace_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "usage_events_workspace_id_fkey";
            columns: ["workspace_id"];
            isOneToOne: false;
            referencedRelation: "workspaces";
            referencedColumns: ["id"];
          },
        ];
      };
      workspace_members: {
        Row: {
          created_at: string;
          role: string;
          user_id: string;
          workspace_id: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          role: string;
          user_id: string;
          workspace_id: string;
        };
        Update: {
          created_at?: string;
          role?: string;
          user_id?: string;
          workspace_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "workspace_members_workspace_id_fkey";
            columns: ["workspace_id"];
            isOneToOne: false;
            referencedRelation: "workspaces";
            referencedColumns: ["id"];
          },
        ];
      };
      workspaces: {
        Row: {
          created_at: string;
          id: string;
          name: string;
          plan: string;
          retention_months: number;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          id?: string;
          name: string;
          plan?: string;
          retention_months?: number;
        };
        Update: {
          created_at?: string;
          id?: string;
          name?: string;
          plan?: string;
          retention_months?: number;
        };
        Relationships: [];
      };
    };
    Views: {
      [_ in never]: never;
    };
    Functions: {
      can_access_deck: { Args: { deck_id: string }; Returns: boolean };
      can_access_session: { Args: { session_id: string }; Returns: boolean };
      can_access_session_item: { Args: { session_item_id: string }; Returns: boolean };
      claim_conversion_job: {
        Args: { p_stale_after?: string };
        Returns: {
          attempts: number;
          created_at: string;
          created_by: string | null;
          deck_id: string;
          error: string | null;
          finished_at: string | null;
          id: string;
          insert_at_position: number | null;
          locked_at: string | null;
          mime: string | null;
          original_name: string | null;
          original_path: string;
          original_removed_at: string | null;
          page_count: number | null;
          size_bytes: number | null;
          status: string;
          workspace_id: string;
        }[];
        SetofOptions: {
          from: "*";
          to: "conversion_jobs";
          isOneToOne: false;
          isSetofReturn: true;
        };
      };
      cleanup_expired_data: { Args: Record<PropertyKey, never>; Returns: Json };
      complete_conversion_job: {
        Args: { p_attempt: number; p_job_id: string; p_pages: Json };
        Returns: number;
      };
      conversion_stale_after: { Args: Record<PropertyKey, never>; Returns: string };
      create_session: {
        Args: {
          p_deck_id: string;
          p_identity_mode?: string;
          p_instant_feedback?: boolean;
          p_join_code: string;
          p_mode?: string;
        };
        Returns: {
          created_at: string;
          created_by: string | null;
          current_position: number;
          deck_id: string | null;
          ended_at: string | null;
          id: string;
          identity_mode: string;
          join_code: string;
          max_position_reached: number;
          mode: string;
          participant_data_deleted_at: string | null;
          results_on_screen: boolean;
          settings: NonNullable<Json>;
          started_at: string | null;
          state_version: number;
          status: string;
          title: string | null;
          workspace_id: string;
        };
        SetofOptions: {
          from: "*";
          to: "sessions";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      deck_delete_item: { Args: { p_item_id: string }; Returns: string };
      deck_insert_item: {
        Args: {
          p_answer_key?: Json;
          p_content: Json;
          p_deck_id: string;
          p_extracted_text?: string;
          p_height?: number;
          p_image_path?: string;
          p_position: number;
          p_settings?: Json;
          p_thumb_path?: string;
          p_type: string;
          p_width?: number;
        };
        Returns: {
          answer_key: Json | null;
          content: NonNullable<Json>;
          created_at: string;
          deck_id: string;
          extracted_text: string | null;
          height: number | null;
          id: string;
          image_path: string | null;
          position: number;
          settings: NonNullable<Json>;
          source_job_id: string | null;
          speaker_notes: string | null;
          thumb_path: string | null;
          type: string;
          width: number | null;
        };
        SetofOptions: {
          from: "*";
          to: "items";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      deck_reorder_items: { Args: { p_deck_id: string; p_item_ids: string[] }; Returns: undefined };
      delete_session: { Args: { p_session_id: string }; Returns: boolean };
      fail_conversion_job: {
        Args: { p_attempt: number; p_error: string; p_job_id: string; p_retry?: boolean };
        Returns: string;
      };
      is_workspace_member: { Args: { workspace_id: string }; Returns: boolean };
      is_workspace_owner: { Args: { workspace_id: string }; Returns: boolean };
      item_results: {
        Args: { p_include_hidden?: boolean; p_session_item_id: string };
        Returns: Json;
      };
      lock_deck: { Args: { p_deck_id: string }; Returns: undefined };
      moderate_entry: {
        Args: {
          p_hidden: boolean;
          p_response_id?: string;
          p_session_id: string;
          p_session_item_id: string;
          p_word?: string;
        };
        Returns: number;
      };
      orphaned_slide_files: { Args: { p_limit?: number }; Returns: string[] };
      paced_state_raw: { Args: { p_participant_id: string; p_session_id: string }; Returns: Json };
      participant_state_raw: {
        Args: { p_participant_id: string; p_session_id: string };
        Returns: Json;
      };
      rate_limit_count: { Args: { p_key: string; p_window_seconds: number }; Returns: number };
      rate_limit_hit: { Args: { p_key: string; p_window_seconds: number }; Returns: number };
      rate_limit_window: { Args: { p_window_seconds: number }; Returns: string };
      session_apply_action: {
        Args: {
          p_action: string;
          p_expected_version: number;
          p_position?: number;
          p_session_id: string;
        };
        Returns: Json;
      };
      session_export: { Args: { p_session_id: string }; Returns: Json };
      session_progress: { Args: { p_session_id: string }; Returns: Json };
      session_report: { Args: { p_session_id: string }; Returns: Json };
      set_session_image_urls: {
        Args: { p_expires_at: string; p_session_id: string; p_urls: Json };
        Returns: undefined;
      };
      submit_response: {
        Args: {
          p_is_correct: boolean;
          p_participant_id: string;
          p_payload: Json;
          p_session_id: string;
          p_session_item_id: string;
        };
        Returns: string;
      };
      toggle_lost: { Args: { p_participant_id: string; p_session_id: string }; Returns: Json };
      touch_conversion_job: { Args: { p_attempt: number; p_job_id: string }; Returns: boolean };
      workspace_storage_files: {
        Args: { p_workspace_id: string };
        Returns: {
          bucket: string;
          path: string;
        }[];
      };
    };
    Enums: {
      [_ in never]: never;
    };
    CompositeTypes: {
      [_ in never]: never;
    };
  };
};

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">;

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">];

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R;
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] & DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R;
      }
      ? R
      : never
    : never;

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    keyof DefaultSchema["Tables"] | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I;
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I;
      }
      ? I
      : never
    : never;

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    keyof DefaultSchema["Tables"] | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U;
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U;
      }
      ? U
      : never
    : never;

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    keyof DefaultSchema["Enums"] | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never;

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    keyof DefaultSchema["CompositeTypes"] | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never;

export const Constants = {
  public: {
    Enums: {},
  },
} as const;
