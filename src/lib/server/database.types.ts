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
    PostgrestVersion: "14.18"
  }
  public: {
    Tables: {
      inventory: {
        Row: {
          low_stock_threshold: number
          on_hand: number
          product_slug: string
          reserved: number
          updated_at: string
        }
        Insert: {
          low_stock_threshold?: number
          on_hand?: number
          product_slug: string
          reserved?: number
          updated_at?: string
        }
        Update: {
          low_stock_threshold?: number
          on_hand?: number
          product_slug?: string
          reserved?: number
          updated_at?: string
        }
        Relationships: []
      }
      inventory_movements: {
        Row: {
          actor_id: string | null
          created_at: string
          delta: number
          id: number
          order_id: string | null
          product_slug: string
          reason: Database["public"]["Enums"]["stock_reason"]
        }
        Insert: {
          actor_id?: string | null
          created_at?: string
          delta: number
          id?: never
          order_id?: string | null
          product_slug: string
          reason: Database["public"]["Enums"]["stock_reason"]
        }
        Update: {
          actor_id?: string | null
          created_at?: string
          delta?: number
          id?: never
          order_id?: string | null
          product_slug?: string
          reason?: Database["public"]["Enums"]["stock_reason"]
        }
        Relationships: [
          {
            foreignKeyName: "inventory_movements_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "inventory_movements_product_slug_fkey"
            columns: ["product_slug"]
            isOneToOne: false
            referencedRelation: "inventory"
            referencedColumns: ["product_slug"]
          },
        ]
      }
      order_events: {
        Row: {
          actor_id: string | null
          created_at: string
          data: Json
          id: number
          order_id: string
          type: string
        }
        Insert: {
          actor_id?: string | null
          created_at?: string
          data?: Json
          id?: never
          order_id: string
          type: string
        }
        Update: {
          actor_id?: string | null
          created_at?: string
          data?: Json
          id?: never
          order_id?: string
          type?: string
        }
        Relationships: [
          {
            foreignKeyName: "order_events_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
        ]
      }
      order_items: {
        Row: {
          id: number
          name: string
          order_id: string
          product_slug: string
          quantity: number
          unit_price_cents: number
        }
        Insert: {
          id?: never
          name: string
          order_id: string
          product_slug: string
          quantity: number
          unit_price_cents: number
        }
        Update: {
          id?: never
          name?: string
          order_id?: string
          product_slug?: string
          quantity?: number
          unit_price_cents?: number
        }
        Relationships: [
          {
            foreignKeyName: "order_items_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
        ]
      }
      orders: {
        Row: {
          amount_refunded_cents: number
          cancelled_at: string | null
          carrier: string | null
          created_at: string
          currency: string
          email: string | null
          fulfilled_at: string | null
          id: string
          needs_attention: boolean
          number: string
          paid_at: string | null
          reservation_expires_at: string | null
          restocked_at: string | null
          shipping_address: Json | null
          shipping_cents: number
          status: Database["public"]["Enums"]["order_status"]
          stripe_checkout_session_id: string | null
          stripe_payment_intent_id: string | null
          subtotal_cents: number
          tax_cents: number
          total_cents: number
          tracking_number: string | null
          updated_at: string
          user_id: string | null
        }
        Insert: {
          amount_refunded_cents?: number
          cancelled_at?: string | null
          carrier?: string | null
          created_at?: string
          currency?: string
          email?: string | null
          fulfilled_at?: string | null
          id?: string
          needs_attention?: boolean
          number?: string
          paid_at?: string | null
          reservation_expires_at?: string | null
          restocked_at?: string | null
          shipping_address?: Json | null
          shipping_cents: number
          status?: Database["public"]["Enums"]["order_status"]
          stripe_checkout_session_id?: string | null
          stripe_payment_intent_id?: string | null
          subtotal_cents: number
          tax_cents?: number
          total_cents: number
          tracking_number?: string | null
          updated_at?: string
          user_id?: string | null
        }
        Update: {
          amount_refunded_cents?: number
          cancelled_at?: string | null
          carrier?: string | null
          created_at?: string
          currency?: string
          email?: string | null
          fulfilled_at?: string | null
          id?: string
          needs_attention?: boolean
          number?: string
          paid_at?: string | null
          reservation_expires_at?: string | null
          restocked_at?: string | null
          shipping_address?: Json | null
          shipping_cents?: number
          status?: Database["public"]["Enums"]["order_status"]
          stripe_checkout_session_id?: string | null
          stripe_payment_intent_id?: string | null
          subtotal_cents?: number
          tax_cents?: number
          total_cents?: number
          tracking_number?: string | null
          updated_at?: string
          user_id?: string | null
        }
        Relationships: []
      }
      profiles: {
        Row: {
          created_at: string
          deletion_requested_at: string | null
          full_name: string
          id: string
          stripe_customer_id: string | null
        }
        Insert: {
          created_at?: string
          deletion_requested_at?: string | null
          full_name?: string
          id: string
          stripe_customer_id?: string | null
        }
        Update: {
          created_at?: string
          deletion_requested_at?: string | null
          full_name?: string
          id?: string
          stripe_customer_id?: string | null
        }
        Relationships: []
      }
      rate_limits: {
        Row: {
          count: number
          key: string
          window_start: string
        }
        Insert: {
          count?: number
          key: string
          window_start: string
        }
        Update: {
          count?: number
          key?: string
          window_start?: string
        }
        Relationships: []
      }
      stripe_events: {
        Row: {
          id: string
          processed_at: string
          type: string
        }
        Insert: {
          id: string
          processed_at?: string
          type: string
        }
        Update: {
          id?: string
          processed_at?: string
          type?: string
        }
        Relationships: []
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      admin_add_note: {
        Args: { p_note: string; p_order_id: string }
        Returns: undefined
      }
      admin_cancel_order: {
        Args: { p_order_id: string; p_refund_id: string }
        Returns: undefined
      }
      admin_deletion_requests: {
        Args: never
        Returns: {
          email: string
          full_name: string
          id: string
          requested_at: string
        }[]
      }
      admin_fulfil_order: {
        Args: {
          p_carrier: string
          p_order_id: string
          p_tracking_number: string
        }
        Returns: undefined
      }
      admin_record_refund: {
        Args: {
          p_amount_cents: number
          p_order_id: string
          p_refund_id: string
          p_restock: boolean
        }
        Returns: undefined
      }
      admin_resolve_attention: {
        Args: { p_order_id: string }
        Returns: undefined
      }
      admin_restock: {
        Args: { p_quantity: number; p_slug: string }
        Returns: undefined
      }
      admin_set_stock: {
        Args: {
          p_low_stock_threshold: number
          p_on_hand: number
          p_slug: string
        }
        Returns: undefined
      }
      assert_admin: { Args: never; Returns: undefined }
      attach_checkout_session: {
        Args: { p_order_id: string; p_session_id: string }
        Returns: undefined
      }
      check_rate_limit: {
        Args: { p_key: string; p_limit: number; p_window_seconds: number }
        Returns: boolean
      }
      claim_guest_orders: { Args: never; Returns: number }
      commit_stock: { Args: { p_order_id: string }; Returns: undefined }
      create_pending_order: {
        Args: {
          p_email: string
          p_expires_at: string
          p_items: Json
          p_shipping_cents: number
          p_subtotal_cents: number
          p_tax_cents: number
          p_user_id: string
        }
        Returns: Json
      }
      handle_charge_refunded: {
        Args: {
          p_amount_cents: number
          p_amount_refunded_cents: number
          p_event_id: string
          p_payment_intent_id: string
        }
        Returns: string
      }
      handle_checkout_completed: {
        Args: {
          p_currency: string
          p_customer_id: string
          p_email: string
          p_event_id: string
          p_order_id: string
          p_payment_intent_id: string
          p_session_id: string
          p_shipping_address: Json
          p_shipping_cents: number
          p_subtotal_cents: number
          p_tax_cents: number
          p_total_cents: number
        }
        Returns: string
      }
      handle_checkout_expired: {
        Args: { p_event_id: string; p_order_id: string }
        Returns: string
      }
      handle_dispute_created: {
        Args: {
          p_dispute: Json
          p_event_id: string
          p_payment_intent_id: string
        }
        Returns: string
      }
      is_admin: { Args: never; Returns: boolean }
      lock_order_stock: { Args: { p_order_id: string }; Returns: undefined }
      record_stripe_event: {
        Args: { p_event_id: string; p_type: string }
        Returns: boolean
      }
      release_expired_reservations: { Args: never; Returns: number }
      release_stock: {
        Args: { p_order_id: string; p_reason?: string }
        Returns: boolean
      }
      request_account_deletion: { Args: never; Returns: undefined }
      reserve_stock: { Args: { p_order_id: string }; Returns: undefined }
      restock_order: {
        Args: { p_actor?: string; p_order_id: string }
        Returns: boolean
      }
      stock_levels: {
        Args: never
        Returns: {
          product_slug: string
          state: string
        }[]
      }
    }
    Enums: {
      order_status:
        | "pending_payment"
        | "paid"
        | "fulfilled"
        | "expired"
        | "cancelled"
        | "refunded"
        | "partially_refunded"
      stock_reason: "restock" | "sale" | "cancel" | "adjustment"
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
  public: {
    Enums: {
      order_status: [
        "pending_payment",
        "paid",
        "fulfilled",
        "expired",
        "cancelled",
        "refunded",
        "partially_refunded",
      ],
      stock_reason: ["restock", "sale", "cancel", "adjustment"],
    },
  },
} as const
