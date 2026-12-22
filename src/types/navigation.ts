export type RootStackParamList = {
  GuestTabs: undefined;
  CustomerTabs: undefined;
  AdminTabs: undefined;
  Login: undefined;
  Register: undefined;
  PublicActions: { publicId?: string };
};

/** The catalog service a lookbook card books (see `findLookbookService`). */
export interface LookbookStyle {
  serviceId: number;
  serviceName: string;
  category: string;
}

export type BookingParams = {
  preselectedService?: string;
  preselectedBarber?: string;
  lookbookStyle?: LookbookStyle;
};

export type GuestTabParamList = {
  Home: undefined;
  Booking: BookingParams;
  Catalog: undefined;
  Lookbook: undefined;
};

export type CustomerTabParamList = {
  CustomerAppointments: undefined;
  NewBooking: BookingParams | undefined;
  CustomerCatalog: undefined;
};

export type AdminTabParamList = {
  AdminAppointments: undefined;
  AdminCalendar: undefined;
  AdminCatalog: undefined;
  AdminSchedules: undefined;
  AdminNotifications: undefined;
};
