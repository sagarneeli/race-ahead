import { Haptics, ImpactStyle, NotificationType } from "@capacitor/haptics";

/** Short shakes of the phone. Devices that cannot do it stay still. */
export const buzz = {
  hit: (hard: number) => void Haptics.impact({ style: hard > 0.5 ? ImpactStyle.Heavy : ImpactStyle.Medium }).catch(() => {}),
  curb: () => void Haptics.impact({ style: ImpactStyle.Light }).catch(() => {}),
  finish: () => void Haptics.notification({ type: NotificationType.Success }).catch(() => {}),
};
