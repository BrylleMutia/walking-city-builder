// Generated from the Supabase schema (project walking-pack-city-builder).
// Regenerate after changing the database; don't edit by hand.

export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  __InternalSupabase: {
    PostgrestVersion: "14.18"
  }
  public: {
    Tables: {
      card_sets: {
        Row: { id: string; is_active: boolean; name: string; price: number; sort_order: number; tagline: string }
        Insert: { id: string; is_active?: boolean; name: string; price: number; sort_order?: number; tagline?: string }
        Update: { id?: string; is_active?: boolean; name?: string; price?: number; sort_order?: number; tagline?: string }
        Relationships: []
      }
      cities: {
        Row: { created_at: string; expansions: number; height: number; id: string; min_x: number; min_y: number; name: string | null; position: number; user_id: string; width: number }
        Insert: { created_at?: string; expansions?: number; height?: number; id?: string; min_x?: number; min_y?: number; name?: string | null; position: number; user_id: string; width?: number }
        Update: { created_at?: string; expansions?: number; height?: number; id?: string; min_x?: number; min_y?: number; name?: string | null; position?: number; user_id?: string; width?: number }
        Relationships: [
          { foreignKeyName: "cities_user_id_fkey"; columns: ["user_id"]; isOneToOne: false; referencedRelation: "profiles"; referencedColumns: ["id"] },
        ]
      }
      city_tiles: {
        Row: { city_id: string; item_id: string; placed_at: string; user_id: string; x: number; y: number }
        Insert: { city_id: string; item_id: string; placed_at?: string; user_id: string; x: number; y: number }
        Update: { city_id?: string; item_id?: string; placed_at?: string; user_id?: string; x?: number; y?: number }
        Relationships: [
          { foreignKeyName: "city_tiles_city_id_fkey"; columns: ["city_id"]; isOneToOne: false; referencedRelation: "cities"; referencedColumns: ["id"] },
          { foreignKeyName: "city_tiles_item_id_fkey"; columns: ["item_id"]; isOneToOne: false; referencedRelation: "items"; referencedColumns: ["id"] },
          { foreignKeyName: "city_tiles_user_id_fkey"; columns: ["user_id"]; isOneToOne: false; referencedRelation: "profiles"; referencedColumns: ["id"] },
        ]
      }
      daily_steps: {
        Row: { day: string; goal: number; steps: number; updated_at: string; user_id: string }
        Insert: { day: string; goal: number; steps?: number; updated_at?: string; user_id: string }
        Update: { day?: string; goal?: number; steps?: number; updated_at?: string; user_id?: string }
        Relationships: [
          { foreignKeyName: "daily_steps_user_id_fkey"; columns: ["user_id"]; isOneToOne: false; referencedRelation: "profiles"; referencedColumns: ["id"] },
        ]
      }
      game_config: {
        Row: { cards_per_pack: number; city_price_step: number; epic_floor: number; expand_lots: number; expand_price_step: number; foil_chance: number; foil_set_wood: number; grid_size: number; id: boolean; max_cities: number; max_city_size: number; max_daily_steps: number; pity_hard: number; pity_soft_start: number; pity_soft_step: number; starting_balance: number; streak_every: number; streak_wood: number; streak_wood_step: number; wood_drop_chance: number }
        Insert: { cards_per_pack?: number; city_price_step?: number; epic_floor?: number; expand_lots?: number; expand_price_step?: number; foil_chance?: number; foil_set_wood?: number; grid_size?: number; id?: boolean; max_cities?: number; max_city_size?: number; max_daily_steps?: number; pity_hard?: number; pity_soft_start?: number; pity_soft_step?: number; starting_balance?: number; streak_every?: number; streak_wood?: number; streak_wood_step?: number; wood_drop_chance?: number }
        Update: { cards_per_pack?: number; city_price_step?: number; epic_floor?: number; expand_lots?: number; expand_price_step?: number; foil_chance?: number; foil_set_wood?: number; grid_size?: number; id?: boolean; max_cities?: number; max_city_size?: number; max_daily_steps?: number; pity_hard?: number; pity_soft_start?: number; pity_soft_step?: number; starting_balance?: number; streak_every?: number; streak_wood?: number; streak_wood_step?: number; wood_drop_chance?: number }
        Relationships: []
      }
      inventory: {
        Row: { foil_cards: number; item_id: string; quantity: number; user_id: string }
        Insert: { foil_cards?: number; item_id: string; quantity?: number; user_id: string }
        Update: { foil_cards?: number; item_id?: string; quantity?: number; user_id?: string }
        Relationships: [
          { foreignKeyName: "inventory_item_id_fkey"; columns: ["item_id"]; isOneToOne: false; referencedRelation: "items"; referencedColumns: ["id"] },
          { foreignKeyName: "inventory_user_id_fkey"; columns: ["user_id"]; isOneToOne: false; referencedRelation: "profiles"; referencedColumns: ["id"] },
        ]
      }
      items: {
        Row: { cells: Json; foil_reward: boolean; id: string; kind: string; name: string; rarity: string; set_id: string; tiles_per_card: number; walkable: boolean }
        Insert: { cells?: Json; foil_reward?: boolean; id: string; kind: string; name: string; rarity: string; set_id: string; tiles_per_card?: number; walkable?: boolean }
        Update: { cells?: Json; foil_reward?: boolean; id?: string; kind?: string; name?: string; rarity?: string; set_id?: string; tiles_per_card?: number; walkable?: boolean }
        Relationships: [
          { foreignKeyName: "items_rarity_fkey"; columns: ["rarity"]; isOneToOne: false; referencedRelation: "rarities"; referencedColumns: ["id"] },
          { foreignKeyName: "items_set_id_fkey"; columns: ["set_id"]; isOneToOne: false; referencedRelation: "card_sets"; referencedColumns: ["id"] },
        ]
      }
      notifications: {
        Row: { body: string; broadcast_id: string | null; created_at: string; id: string; kind: string; link: string | null; read_at: string | null; title: string; user_id: string }
        Insert: { body: string; broadcast_id?: string | null; created_at?: string; id?: string; kind: string; link?: string | null; read_at?: string | null; title: string; user_id: string }
        Update: { body?: string; broadcast_id?: string | null; created_at?: string; id?: string; kind?: string; link?: string | null; read_at?: string | null; title?: string; user_id?: string }
        Relationships: [
          { foreignKeyName: "notifications_user_id_fkey"; columns: ["user_id"]; isOneToOne: false; referencedRelation: "profiles"; referencedColumns: ["id"] },
        ]
      }
      pack_cards: {
        Row: { foil: boolean; item_id: string; opening_id: string; position: number; rarity: string }
        Insert: { foil?: boolean; item_id: string; opening_id: string; position: number; rarity: string }
        Update: { foil?: boolean; item_id?: string; opening_id?: string; position?: number; rarity?: string }
        Relationships: [
          { foreignKeyName: "pack_cards_item_id_fkey"; columns: ["item_id"]; isOneToOne: false; referencedRelation: "items"; referencedColumns: ["id"] },
          { foreignKeyName: "pack_cards_opening_id_fkey"; columns: ["opening_id"]; isOneToOne: false; referencedRelation: "pack_openings"; referencedColumns: ["id"] },
          { foreignKeyName: "pack_cards_rarity_fkey"; columns: ["rarity"]; isOneToOne: false; referencedRelation: "rarities"; referencedColumns: ["id"] },
        ]
      }
      pack_openings: {
        Row: { cost: number; created_at: string; id: string; set_id: string; user_id: string }
        Insert: { cost: number; created_at?: string; id?: string; set_id: string; user_id: string }
        Update: { cost?: number; created_at?: string; id?: string; set_id?: string; user_id?: string }
        Relationships: [
          { foreignKeyName: "pack_openings_set_id_fkey"; columns: ["set_id"]; isOneToOne: false; referencedRelation: "card_sets"; referencedColumns: ["id"] },
          { foreignKeyName: "pack_openings_user_id_fkey"; columns: ["user_id"]; isOneToOne: false; referencedRelation: "profiles"; referencedColumns: ["id"] },
        ]
      }
      profiles: {
        Row: { avatar_id: string; balance: number; created_at: string; display_name: string; id: string; is_tester: boolean; lifetime_steps: number; packs_opened: number; step_goal: number; updated_at: string }
        Insert: { avatar_id?: string; balance?: number; created_at?: string; display_name?: string; id: string; is_tester?: boolean; lifetime_steps?: number; packs_opened?: number; step_goal?: number; updated_at?: string }
        Update: { avatar_id?: string; balance?: number; created_at?: string; display_name?: string; id?: string; is_tester?: boolean; lifetime_steps?: number; packs_opened?: number; step_goal?: number; updated_at?: string }
        Relationships: []
      }
      push_tokens: {
        Row: { news: boolean; platform: string; token: string; updated_at: string; user_id: string }
        Insert: { news?: boolean; platform: string; token: string; updated_at?: string; user_id: string }
        Update: { news?: boolean; platform?: string; token?: string; updated_at?: string; user_id?: string }
        Relationships: [
          { foreignKeyName: "push_tokens_user_id_fkey"; columns: ["user_id"]; isOneToOne: false; referencedRelation: "profiles"; referencedColumns: ["id"] },
        ]
      }
      rarities: {
        Row: { foil_wood: number; id: string; recycle_wood: number; tier: number; weight: number }
        Insert: { foil_wood?: number; id: string; recycle_wood?: number; tier: number; weight: number }
        Update: { foil_wood?: number; id?: string; recycle_wood?: number; tier?: number; weight?: number }
        Relationships: []
      }
      streak_rewards: {
        Row: { created_at: string; day: string; days: number; user_id: string; wood: number }
        Insert: { created_at?: string; day: string; days: number; user_id: string; wood: number }
        Update: { created_at?: string; day?: string; days?: number; user_id?: string; wood?: number }
        Relationships: [
          { foreignKeyName: "streak_rewards_user_id_fkey"; columns: ["user_id"]; isOneToOne: false; referencedRelation: "profiles"; referencedColumns: ["id"] },
        ]
      }
    }
    Views: { [_ in never]: never }
    Functions: {
      buy_pack: {
        Args: { p_force_foil?: boolean; p_force_legendary?: boolean; p_set_id: string }
        Returns: Json
      }
      clear_city: { Args: { p_city_id: string }; Returns: Json }
      create_city: { Args: { p_name?: string }; Returns: Json }
      delete_account: { Args: never; Returns: undefined }
      delete_city: { Args: { p_city_id: string }; Returns: Json }
      delete_guest_account: { Args: never; Returns: undefined }
      // Service role only (push-news receipts, #43), guarded by the Vault secret.
      due_push_tickets: { Args: { p_limit?: number; p_secret: string }; Returns: { id: string }[] }
      expand_city: { Args: { p_city_id: string; p_side: string }; Returns: Json }
      forget_push_tokens: { Args: { p_secret: string; p_tokens: string[] }; Returns: number }
      get_city: { Args: { p_city_id: string }; Returns: Json }
      get_my_pulls: { Args: { p_limit?: number; p_offset?: number; p_set_id?: string }; Returns: Json }
      get_my_state: { Args: { p_city_id?: string; p_since?: string }; Returns: Json }
      get_my_stats: { Args: never; Returns: Json }
      get_my_streak: { Args: never; Returns: Json }
      mark_notifications_read: { Args: { p_ids: string[] }; Returns: number }
      // The overloads without p_city_id act on the first city (apps from before multi_city).
      move_item:
        | { Args: { p_city_id: string; p_from_x: number; p_from_y: number; p_to_x: number; p_to_y: number }; Returns: Json }
        | { Args: { p_from_x: number; p_from_y: number; p_to_x: number; p_to_y: number }; Returns: Json }
      // Service role only (the push-news Edge Function), guarded by the Vault secret.
      news_push_tokens: { Args: { p_secret: string; p_user_id?: string }; Returns: { token: string }[] }
      place_item:
        | { Args: { p_city_id: string; p_item_id: string; p_x: number; p_y: number }; Returns: Json }
        | { Args: { p_item_id: string; p_x: number; p_y: number }; Returns: Json }
      record_news_push: { Args: { p_broadcast_id: string; p_failed: number; p_removed: number; p_secret: string; p_sent: number }; Returns: boolean }
      recycle_cards: { Args: { p_items: Json }; Returns: Json }
      register_push_token: { Args: { p_news: boolean; p_platform: string; p_token: string }; Returns: undefined }
      remove_item:
        | { Args: { p_city_id: string; p_x: number; p_y: number }; Returns: Json }
        | { Args: { p_x: number; p_y: number }; Returns: Json }
      rename_city: { Args: { p_city_id: string; p_name: string }; Returns: Json }
      reset_progress: { Args: never; Returns: Json }
      save_push_tickets: { Args: { p_secret: string; p_tickets: Json }; Returns: number }
      send_feedback: { Args: { p_info?: Json; p_kind: string; p_message: string; p_reply_email?: string }; Returns: undefined }
      settle_push_tickets: { Args: { p_checked: string[]; p_dead: string[]; p_secret: string }; Returns: number }
      sync_steps: { Args: { p_day: string; p_steps: number }; Returns: Json }
      unregister_push_token: { Args: { p_token: string }; Returns: boolean }
      update_profile: { Args: { p_avatar_id?: string; p_day?: string; p_display_name?: string; p_step_goal?: number }; Returns: Json }
    }
    Enums: { [_ in never]: never }
    CompositeTypes: { [_ in never]: never }
  }
}
