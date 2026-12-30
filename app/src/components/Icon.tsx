// Every icon in the app goes through here, named by what it MEANS, not by its picture.
// Phosphor icons, filled by default: solid shapes read better in sun and for older eyes
// (canvas's research, 15 Dec 2026). To change a picture, change it here once.
// Each icon file is imported on its own so the app doesn't bundle all ~1,500 icons.
import MaterialCommunityIcons from "@expo/vector-icons/MaterialCommunityIcons";
import { useTranslation } from "react-i18next";
import type { Icon as PhosphorIcon } from "phosphor-react-native";
import { BellRingingIcon } from "phosphor-react-native/src/icons/BellRinging";
import { CalendarCheckIcon } from "phosphor-react-native/src/icons/CalendarCheck";
import { CaretDownIcon } from "phosphor-react-native/src/icons/CaretDown";
import { CaretLeftIcon } from "phosphor-react-native/src/icons/CaretLeft";
import { CaretRightIcon } from "phosphor-react-native/src/icons/CaretRight";
import { CaretUpIcon } from "phosphor-react-native/src/icons/CaretUp";
import { CheckIcon } from "phosphor-react-native/src/icons/Check";
import { CheckCircleIcon } from "phosphor-react-native/src/icons/CheckCircle";
import { CheckFatIcon } from "phosphor-react-native/src/icons/CheckFat";
import { ClockIcon } from "phosphor-react-native/src/icons/Clock";
import { ClockCounterClockwiseIcon } from "phosphor-react-native/src/icons/ClockCounterClockwise";
import { CloudIcon } from "phosphor-react-native/src/icons/Cloud";
import { CloudSunIcon } from "phosphor-react-native/src/icons/CloudSun";
import { DeviceMobileIcon } from "phosphor-react-native/src/icons/DeviceMobile";
import { DropIcon } from "phosphor-react-native/src/icons/Drop";
import { EyeIcon } from "phosphor-react-native/src/icons/Eye";
import { GaugeIcon } from "phosphor-react-native/src/icons/Gauge";
import { GlobeIcon } from "phosphor-react-native/src/icons/Globe";
import { HandPointingIcon } from "phosphor-react-native/src/icons/HandPointing";
import { HandTapIcon } from "phosphor-react-native/src/icons/HandTap";
import { LeafIcon } from "phosphor-react-native/src/icons/Leaf";
import { MinusIcon } from "phosphor-react-native/src/icons/Minus";
import { MapPinIcon } from "phosphor-react-native/src/icons/MapPin";
import { MapPinAreaIcon } from "phosphor-react-native/src/icons/MapPinArea";
import { MapTrifoldIcon } from "phosphor-react-native/src/icons/MapTrifold";
import { MoonIcon } from "phosphor-react-native/src/icons/Moon";
import { NavigationArrowIcon } from "phosphor-react-native/src/icons/NavigationArrow";
import { PlantIcon } from "phosphor-react-native/src/icons/Plant";
import { SnowflakeIcon } from "phosphor-react-native/src/icons/Snowflake";
import { SunIcon } from "phosphor-react-native/src/icons/Sun";
import { ThermometerHotIcon } from "phosphor-react-native/src/icons/ThermometerHot";
import { UserCircleIcon } from "phosphor-react-native/src/icons/UserCircle";
import { WarningIcon } from "phosphor-react-native/src/icons/Warning";
import { WarningOctagonIcon } from "phosphor-react-native/src/icons/WarningOctagon";
import { WifiSlashIcon } from "phosphor-react-native/src/icons/WifiSlash";
import { WindIcon } from "phosphor-react-native/src/icons/Wind";
import { XIcon } from "phosphor-react-native/src/icons/X";
import { GearSixIcon } from "phosphor-react-native/src/icons/GearSix";
import { CameraIcon } from "phosphor-react-native/src/icons/Camera";
import { UsersIcon } from "phosphor-react-native/src/icons/Users";
import { UserPlusIcon } from "phosphor-react-native/src/icons/UserPlus";
import { SignOutIcon } from "phosphor-react-native/src/icons/SignOut";
import { ClipboardTextIcon } from "phosphor-react-native/src/icons/ClipboardText";
import { QuestionIcon } from "phosphor-react-native/src/icons/Question";
import { ArrowCounterClockwiseIcon } from "phosphor-react-native/src/icons/ArrowCounterClockwise";
import { PaperPlaneTiltIcon } from "phosphor-react-native/src/icons/PaperPlaneTilt";
import { ArrowsLeftRightIcon } from "phosphor-react-native/src/icons/ArrowsLeftRight";
import { NoteIcon } from "phosphor-react-native/src/icons/Note";
import { PolygonIcon } from "phosphor-react-native/src/icons/Polygon";
import { PhoneIcon } from "phosphor-react-native/src/icons/Phone";
import { ProhibitIcon } from "phosphor-react-native/src/icons/Prohibit";
import { InfoIcon } from "phosphor-react-native/src/icons/Info";
import { ImageIcon } from "phosphor-react-native/src/icons/Image";
import { BroadcastIcon } from "phosphor-react-native/src/icons/Broadcast";
import { FileArrowUpIcon } from "phosphor-react-native/src/icons/FileArrowUp";
import { PlusIcon } from "phosphor-react-native/src/icons/Plus";
import { KeyIcon } from "phosphor-react-native/src/icons/Key";
import { CopyIcon } from "phosphor-react-native/src/icons/Copy";
import { ArrowsClockwiseIcon } from "phosphor-react-native/src/icons/ArrowsClockwise";
import { ThermometerIcon } from "phosphor-react-native/src/icons/Thermometer";
import { DropHalfIcon } from "phosphor-react-native/src/icons/DropHalf";
import { CrosshairIcon } from "phosphor-react-native/src/icons/Crosshair";
import { ShieldCheckIcon } from "phosphor-react-native/src/icons/ShieldCheck";
import { ArchiveIcon } from "phosphor-react-native/src/icons/Archive";
import { EyeSlashIcon } from "phosphor-react-native/src/icons/EyeSlash";
import { SquaresFourIcon } from "phosphor-react-native/src/icons/SquaresFour";

const ICONS = {
  // Statuses: different SHAPES, not only colours.
  healthy: CheckCircleIcon,
  watch: EyeIcon,
  stressed: WarningIcon,
  critical: WarningOctagonIcon,
  transition: ArrowsClockwiseIcon, // the season is changing
  score: GaugeIcon,
  noData: CloudIcon, // "clouds blocked the satellite"
  // Problems (causes). Salty soil has no Phosphor picture; see below.
  water: DropIcon,
  chlorophyll: LeafIcon,
  vegetation: PlantIcon,
  // Weather warnings
  heat: ThermometerHotIcon,
  wind: WindIcon,
  frost: SnowflakeIcon,
  dry: SunIcon,
  weather: CloudSunIcon,
  // Tabs
  fields: MapTrifoldIcon,
  alerts: BellRingingIcon,
  account: UserCircleIcon,
  // Actions and small marks
  showWhere: MapPinAreaIcon,
  openMaps: NavigationArrowIcon,
  done: CheckFatIcon,
  gotIt: CheckIcon,
  todo: HandPointingIcon,
  tapHint: HandTapIcon,
  close: XIcon,
  more: CaretUpIcon,
  less: CaretDownIcon,
  openList: CaretDownIcon,
  language: GlobeIcon,
  light: SunIcon,
  dark: MoonIcon,
  phone: DeviceMobileIcon,
  forward: CaretRightIcon,
  back: CaretLeftIcon,
  oldData: ClockIcon,
  history: ClockCounterClockwiseIcon,
  thisWeek: CalendarCheckIcon,
  offline: WifiSlashIcon,
  notFound: MapPinIcon,
  // Inspector, admin and sensors
  manage: GearSixIcon,
  camera: CameraIcon,
  people: UsersIcon,
  addPerson: UserPlusIcon,
  photo: ImageIcon,
  sensor: BroadcastIcon,
  upload: FileArrowUpIcon,
  add: PlusIcon,
  minus: MinusIcon,
  key: KeyIcon,
  copy: CopyIcon,
  refresh: ArrowsClockwiseIcon,
  temperature: ThermometerIcon,
  moisture: DropHalfIcon,
  gps: CrosshairIcon,
  verified: ShieldCheckIcon,
  archive: ArchiveIcon,
  eye: EyeIcon,
  eyeOff: EyeSlashIcon,
  dashboard: SquaresFourIcon,
  info: InfoIcon,
  logOut: SignOutIcon,
  report: ClipboardTextIcon,
  help: QuestionIcon,
  redo: ArrowCounterClockwiseIcon,
  send: PaperPlaneTiltIcon,
  different: ArrowsLeftRightIcon, // the crop seen isn't the recorded one
  note: NoteIcon,
  off: ProhibitIcon, // switched off
  call: PhoneIcon,
  addFarm: PolygonIcon,
} satisfies Record<string, PhosphorIcon>;

// Arrows that point "forward" flip in Arabic (right-to-left).
const MIRRORED = new Set<IconName>(["forward", "back", "openMaps", "logOut", "redo", "send"]);

// Filled, these are a white sign in a box. A thick line is clearer.
const LINES = new Set<IconName>(["gotIt", "add", "minus", "close", "forward", "back", "more", "less", "openList"]);

export type IconName = keyof typeof ICONS | "salinity";

type Props = {
  name: IconName;
  size?: number;
  color: string;
  weight?: "fill" | "regular" | "bold";
};

export function Icon({ name, size = 24, color, weight = LINES.has(name) ? "bold" : "fill" }: Props) {
  const { i18n } = useTranslation();
  if (name === "salinity") {
    // No salt picture in Phosphor: a filled salt shaker from Material Community Icons.
    return <MaterialCommunityIcons name="shaker" size={size} color={color} />;
  }
  const Glyph = ICONS[name];
  return (
    <Glyph size={size} color={color} weight={weight} mirrored={i18n.language === "ar" && MIRRORED.has(name)} />
  );
}
