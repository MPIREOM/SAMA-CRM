import { createAdminClient } from "@/lib/supabase/admin";
import { FRONT_DESK_ROLES } from "@/lib/bk/staff";
import { currentStays } from "@/lib/bk/guest-stays";
import { getSettings } from "@/lib/bk/settings";
import { muscatToday } from "@/lib/booking-engine/dates";
import { guardPage, loadErrorMessage } from "@/components/admin/server";
import { NoAccess } from "@/components/admin/no-access";
import { LoadError } from "@/components/admin/load-error";
import { GuestUploadView } from "@/components/admin/guest-upload/guest-upload-view";
import { checkUpload, removeStay, saveUpload, updateStay } from "./actions";

export const dynamic = "force-dynamic";

export default async function GuestUploadPage() {
  const session = await guardPage(FRONT_DESK_ROLES);
  if (!session) return <NoAccess title="Upload guests" />;
  try {
    const admin = createAdminClient();
    const [stays, rooms, { messaging }] = await Promise.all([currentStays(admin), admin.from("bk_rooms").select("room_number"), getSettings()]);
    if (rooms.error) throw new Error(rooms.error.message);
    return (
      <GuestUploadView
        today={muscatToday()}
        hotelRooms={(rooms.data ?? []).map((r) => r.room_number)}
        stays={stays}
        schedule={{ post_stay_days_after: messaging.post_stay_days_after, post_stay_time: messaging.post_stay_time }}
        actions={{ check: checkUpload, save: saveUpload, update: updateStay, remove: removeStay }}
      />
    );
  } catch (e) {
    return <LoadError title="Upload guests" message={loadErrorMessage(e)} />;
  }
}
