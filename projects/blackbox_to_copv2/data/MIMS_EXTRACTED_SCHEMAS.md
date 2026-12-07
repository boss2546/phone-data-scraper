# MIMS Ranger & Wayren — Complete Extracted Wire Schemas (From `SM-G766B` `mims_ranger.apk`)

> สกัดตรงจากแอปจริงบนเครื่องสนาม `com.scytalys.mimsranger.mil` (`base.apk`, 136 MB) เมื่อ `2026-12-01`
> ไฟล์ต้นฉบับที่ดึงออกมาทั้งหมด:
> - APK: [mims_ranger.apk](file:///Users/meuu/Desktop/รวมโปรเจ็ค/แซนบล็อกดึงข้อมูล/projects/blackbox_to_copv2/data/exports/phone_pull_20261201/mims_ranger.apk)
> - `.proto` ทางการ (25 ไฟล์ใน `protocol_buffers/` + 2 ไฟล์รูท = 27 ไฟล์, โหมด Go/libp2p): `data/exports/phone_pull_20261201/extracted_apk/com/scytalys/mimsrangerapiadapter/protocol_buffers/`

---

## ส่วนที่ 1: Wayren Protobuf `*Domain` Schemas (`UDP:14000` / `kotlinx.serialization.protobuf`)

ทุก `*Domain` ที่วิ่งบนท่อ Wayren (`0x80000000` -> `0a <len> <DomainName> 12 <body_len> ...`) สืบทอดจาก `BaseDomain` (ฟิลด์ `1..7`) และเรียงลำดับ Protobuf field ID (`1-based`) ตาม `$$serializer` ด้านล่าง:

### 1.1 `BaseDomain` (ฟิลด์ `f2.f1` .. `f2.f7` ของทุก `*Domain`)
| Field ID | ชื่อฟิลด์ในโค้ด MIMS | Type | ความหมาย |
|---:|---|---|---|
| `f1` | `type` | `MessageType` (enum) | ชนิดข้อความ |
| `f2` | `uniqueId` | `String` | UUID ของแพ็กเก็ต |
| `f3` | `sequenceNumber` | `Long` | เลขลำดับ |
| `f4` | `ackRequired` | `Boolean` | ต้องตอบรับ ACK หรือไม่ |
| `f5` | `ackNumber` | `Long` | เลข ACK |
| `f6` | `messageTimestamp` | `Long` | เวลาสร้างข้อความ (epoch ms) |
| `f7` | `originator` | `IdentifierDomain` | ผู้ส่ง (`f1:guid`, `f2:name`, `f3:createdAt`, `f4:updatedAt`, `f5:expiresAt`) |

### 1.2 `BlueforceDomain`, `TrackDomain`, `PointDomain`, `UnitDomain` (ฟิลด์ `f2.f8` .. `f2.f14`)
| Field ID | ชื่อฟิลด์ | Type / โครงสร้างภายใน |
|---:|---|---|
| `f8` | `unitIp` | `String` |
| `f9` | `unitBlueforceIdentifier` | `IdentifierDomain` (`f1:guid`, `f2:name/callsign`, `f3:createdAt`, `f4:updatedAt`, `f5:expiresAt`) |
| `f10` | `unitDescription` | `String` |
| `f11` | `unitMissionData` | `MissionDataDomain` (`f1:missionIdentifier.{f1:guid}`, `f2:missionType`, `f3:country`, `f4:groupIdentifier`) |
| `f12` | `unitUserRole` | `UserRoleDomain` (`0=LEADER`, `1=GROUP_MEMBER`) |
| `f13` | **`unitTrackData`** | **`TrackDataDomain`** (ดูตาราง 1.3) |
| `f14` | `isOwnUnit` | `Boolean` (`BlueforceDomain` เท่านั้น) |

### 1.3 `TrackDataDomain` (`f2.f13.f1` .. `f2.f13.f15`) & `SphericalPointDataDomain`
| Field Path | ชื่อฟิลด์จริงใน MIMS | ค่า / หน่วย / Enum |
|---|---|---|
| `f2.f13.f1` | `tacticalUnitIdentifier` | `IdentifierDomain` (`f1:guid`, `f2:name` เช่น `boss-Trk3`, `f3:createdAt`, `f4:updatedAt`) |
| `f2.f13.f2` | `trackAlias` | `String` |
| `f2.f13.f3` | `trackSidc` | `String` (เช่น `SHGPU----------`) |
| `f2.f13.f4` | `trackLiveStreamUri` | `String` |
| **`f2.f13.f5.f1`** | `sphericalPointLatitude` | `Double` (WGS-84) |
| **`f2.f13.f5.f2`** | `sphericalPointLongitude` | `Double` (WGS-84) |
| **`f2.f13.f5.f3.f1`** | `sphericalPointElevation.value` | `Double` (ค่า elevation เมตร — `LengthQuantityDomain`) |
| **`f2.f13.f5.f4.f1`** | `sphericalPointAltitude.value` | `Double` (ความสูงเมตร — `LengthQuantityDomain`) |
| `f2.f13.f5.f5` | `sphericalPointAltitudeReferenceMode` | Enum (`0=MSL`, `1=AGL`, `2=HAE`) |
| **`f2.f13.f5.f6.f1`** | `circularErrorType` | Enum (`0=CEP50`, `1=CEP68`, `2=CEP90`, `3=DRMS`, `4=R95`, `5=DEFAULT`) |
| **`f2.f13.f5.f6.f2.f1`** | **`circularErrorValue.value`** | **`Double` (ค่าความคลาดเคลื่อน GPS Accuracy/CE เมตร — ไม่ใช่ความเร็ว!)** |
| **`f2.f13.f6.f1`** | **`trackSpeed.value`** | **`Double` (ความเร็วจริง — `SpeedQuantityDomain`)** |
| `f2.f13.f7` | `trackAffiliation` | Enum (`0=FRIEND`, `1=UNKNOWN`, `2=NEUTRAL`, `3=HOSTILE`, `4=PENDING`, `5=ASSUMED_FRIEND`, `6=SUSPECT`) |
| `f2.f13.f8` | `trackBattleDimension` | Enum (`0=AIR`, `1=SURFACE`, `2=SUBSURFACE`, `3=GROUND_UNIT`, `4=SPACE`, `5=GROUND_EQUIPMENT`, `6=GROUND_INSTALLATION`, `7=SOF`) |
| **`f2.f13.f9.f1`** | **`trackBearing.value`** | **`Double` (องศา — `RotationQuantityDomain`)** |
| `f2.f13.f10` | `trackStatus` | Enum (`0=ACTIVE`, `1=LOST`, `2=DROP`) |
| `f2.f13.f11` | `trackR2` | Enum (`0=LOCAL`, `1=REMOTE`, `2=MISSIONPLAN`, `3=FORWARDED`) |
| `f2.f13.f12` | `trackBroadcast` | `Boolean` |
| `f2.f13.f13.f1` | `trackHeight.value` | `Double` |
| `f2.f13.f14` | `tacticalOperationMode` | Enum / Int |
| `f2.f13.f15` | `trackRelatedImages` | `List<TrackRelatedImageDomain>` (`f1:imageGuid`, `f2:fileName`) |

### 1.4 `*Domain` อื่นๆ ทั้งหมดที่สกัดได้ (หลัง `BaseDomain` `f1..f7`)
- **`ShapeDomain`** (Area / Line / Circle): `f8=shapeIdentifier`, `f9=blueforceIdentifier`, `f10=shapeSphericalPointData`, `f11=drawingData` (`strokeColor, fillColor, strokeThickness`), `f12=drawingType` (`0=POLYLINE, 1=RECTANGLE, 2=CIRCLE, 3=IRREGULAR`), `f13=shapeRadius`, `f14=shapePointsArray[]`, `f15=shapePerimeterLength`, `f16=shapeArea`, `f17=shapeStatus`, `f18=shapeR2`, `f19=shapeHeight`, `f20=shapeAlias`, `f21=shapeIsBroadcast`, `f22=shapeIsGeofence`, `f23=shapeIsRestricted`, `f24=shapeIsFilter`, `f25=shapeDescription`, `f26=shapeMissionGuid`, `f27=sidc`, `f28=showLabel`
- **`RouteDomain`**: `f8=routeIdentifier`, `f9=blueforceIdentifier`, `f10=waypoints[]`, `f11=vehicleType` (`0=WALK, 1=VEHICLE`), `f12=routeIsBroadcast`, `f13=routeStatus`, `f14=routeR2`
- **`AlertDomain`** (SOS / Emergency): `f8=alertIdentifier`, `f9=alertSeverity` (`0=GREEN, 1=YELLOW, 2=RED`), `f10=alertBlueforceIdentifier`, `f11=isProcessed`, `f12=alertIsSelected`
- **`FreeTextDomain`** (Chat / Report): `f8=freeTextIdentifier`, `f9=freeTextGroupRecipientId` (ALLCON GUID=`30703FF4-F1F5-4697-B9D6-97807D97DC8E`), `f10=freeTextParticipants[]`, `f11=freetextParticipantsIps[]`, `f12=freeTextMessageState`, `f13=freeTextFileData[]`, **`f14=freeTextMessageText`**
- **`BiometricsDataDomain`**: `f8=ownerGuid`, `f9=timestamp`, `f10=heartRateVal`, `f11=heartRateVariability`, `f12=hrIsValid`, `f13=respiratoryRateVal`, `f14=rrIsValid`, `f15=skinTemperature`, `f16=coreTemperature`, `f17=tempQuality`, `f18=tempHrState`, `f19=altitude`, `f20=latitude`, `f21=longitude`, `f22=satellites`, `f23=speed`, `f24=heading`, `f25=hdop`, `f26..28=accX/Y/Z`, `f29=distance`, `f30=explosiveDistance`, `f31=playerLoad`, `f32=accumulatedPlayerLoad`, `f33=bloodOxygenPercentage`, `f34=sensorName`, `f35=staleAt`, `f36=expiresAt`
- **`RadioUnitStatusDomain`**: `f8=radioUnitIdentifierDomain`, `f9=ownRadioIp`, `f10=sourceRadio`, `f11=neighbors[]`
- **`JumpMasterDomain`**: `f8=id`, `f9=reporterId`, `f10=jumpAlias`, `f11=jumpType` (`0=HALO, 1=HAHO`), `f12=desiredImpactPoint`, `f13..20=(jumpAtAGL, openAtAGL, kFactor, forwardThrow, aircraftCourse, safeFactorAssembly, safeFactorLanding, numberOfElements)`, `f21=windData`, `f22=waypoints[]`, `f23=description`, `f24=status`, `f25=r2`, `f26=isBroadcast`
- **`FileBroadcastDomain` / `FileDomain`**: `f8=ip`, `f9=fileDataClass` (`f1:fileType, f2:fileGuid, f3:fileName`), `f10=fileDataLength`, `f11=filePayload`, `f12=fileCID` (+ `f13=recipientsBlueforceIdentifiers[]`, `f14=groupRecipientIdentifier`)
- **`*EntityActionDomain`** (`BlueForceEntityActionDomain`, `TrackEntityActionDomain`, `ShapeEntityActionDomain`, `RouteEntityActionDomain`, `JumpMasterEntityActionDomain`, `RadioEntityActionDomain`): `f8=entityCreatedAt`, `f9=entityAction` (`0=DELETE, 1=LOST, 2=DROP`), `f10=<targetIdentifier>`
- **`TrackAssociationDomain` / `ShapeAssociationDomain` / `AssociationLegacyDomain`**: `f8=<assocIdentifier>`, `f9=associatedEntity`, `f10=associationList[]` (`f1:associationTnType, f2:associationTnValue`)
- **`MissionPlanDomain`**: `f8=shapeList[]`, `f9=trackList[]`, `f10=blueforceIdentifier`, `f11=jumpMasterList[]`
- **`MeasurementDomain`**: `f8=identifier`, `f9=fromIdentifier`, `f10=toIdentifier`, `f11=fromPosition`, `f12=toPosition`, `f13=rangeProjected`, `f14=rangeSlant`, `f15=bearingFromTo`, `f16=bearingToFrom`, `f17=isTrackingDisabled`
- **`LineOfSightDomain`**: `f8=identifier`, `f9=center`, `f10=range`, `f11=height`, `f12=isAttachedToUnit`, `f13=isComplete`
- **`LiveStreamDomain`**: `f8=itemUuid`, `f9=url`, `f10=urlName`, `f11=urlCreateUpdateTime`, `f12=isCustomUrl`, `f13=container` (`0=NONE, 1..4=CONTAINER_1..4`), `f14=isDeleted`, `f15=isEdit`, `f16=containsKlvMetadata`, `f17=klvReportingEntityGuid`
- **`LoginDomain`**: `f8=loginIdentifier`, `f9=loginPasswordSalt`, `f10=loginPasswordHash`, `f11=loginToken`, `f12=loginTokenCreatedAt`, `f13=loginTokenLastUpdatedAt`, `f14=blueforceDomain`

---

## ส่วนที่ 2: All 15 ASPIS Multicast DNS JSON Schemas (`UDP:43210` / `UDP Unicast` จาก `Lmm/b`)

สกัดชื่อ Key จริงครบทั้ง 15 Message Id ตาม `MIMS_Ranger_ICD_MULT_DNS Rev 7.0`:

1. **`BLUE_FRC`** (`BlueforceLegacyMessageAPI`):
   `action`, `missionGuid`, `missionType`, `missionName`, `missionCreatedAt`, `missionCountryName`, `trackGuid`, `trackName`, `trackUpdatedAt`, `trackLatitude`, `trackLongitude`, `trackAltitude`, `trackSpeed`, `trackBearing`, `trackLiveStreamUri`, `trackIU`, `trackOriginator`, `trackBattleDimension`, `tacticalOperationMode`
2. **`BFT_RX_EXIT`** (`BlueforceLegacyExitMessageAPI`):
   `action`, `trackGuid`
3. **`TRK_DATA`** (`TacticalUnitLegacyMessageAPI`):
   `action`, `missionGuid`, `missionType`, `missionName`, `missionCreatedAt`, `missionCountryName`, `trackGuid`, `trackName`, `trackAlias`, `trackBattleDimension`, `trackAffiliation`, `trackUpdatedAt`, `trackLatitude`, `trackLongitude`, `trackAltitude`, `trackSpeed`, `trackBearing`, `trackHeight`, `trackType`, `trackDescription`, `trackSIDC`, `trackIU`, `trackOriginator`, `trackLiveStreamUri`, `trackRelatedImageGuids`
4. **`TRK_DEL`** (`TacticalUnitLegacyDeleteMessageAPI`):
   `action`, `trackGuid`
5. **`AREA_RX`** (`AreaLegacyMessageAPI`):
   `action`, `areaGuid`, `missionGuid`, `areaType`, `areaName`, `areaAlias`, `areaLatitude`, `areaLongitude`, `areaAltitude`, `areaHeight`, `areaCreatedAt`, `areaUpdatedAt`, `areaRadius`, `areaLength`, `areaPoints` (`[{x,y,z}]`), `areaArea`, `areaLineColor`, `areaLineThickness`, `areaFillColor`, `areaRestricted`, `areaDescription`, `nonRangerOriginated`, `shapeOriginator`, `sidc`
6. **`AREA_DEL`** (`AreaDeleteLegacyMessageAPI`):
   `action`, `areaGuid`
7. **`TN_ASSOC`** (`AssociationLegacyMessageAPI`):
   `action`, `source`, `track`, `assoc_tns` (`[{associationTnType, associationTnValue}]`)
8. **`TRK_EMRGC_TX`** (`AlertLegacyMessageAPI`):
   `action`, `alertGuid`, `alertName`, `alertCreatedAt`, `alertSeverity`, `trackName`, `trackGuid`
9. **`FREE_TXT`** (`FreeTextLegacyMessageAPI`):
   `action`, `messageFromName`, `messageFromTrackGuid`, `messageToTrackGuids`, `messageToChatName`, `trackNetworkIps`, `messageToTrackNames`, `messageCreatedAt`, `messageTextMessage`, `messageMediaPaths`, `messageMediaPathsFileNames`, `messageMediaTypes`, `messageState`
10. **`RADIO_DATA`** (`RadioUnitLegacyMessageAPI`):
    `action`, `radioUnitGuid`, `radioUnitName`, `radioUnitCreatedAt`, `radioUnitUpdatedAt`, `ownRadioIp`, `sourceRadio`, `neighbors` (`[{neighborRadioGuid, neighborRadioName, neighborRadioCreatedAt, neighborRadioUpdatedAt, neighborRadioMacAddress, neighborRadioIp, neighborInterfaceName, metrics:[RSSI/SINR/SNR], neighborRadioLatitude, neighborRadioLongitude, neighborRadioAltitude, neighborRadioSpeed, distanceToNeighborRadio, neighborLinkQualityStatus, neighborRadioStatus}]`)
11. **`ROUTE_RX`** (`RouteLegacyMessageAPI`):
    `action`, `routeGuid`, `routeName`, `routeWaypoints` (`[{x,y,z}]`), `routeVehicleType`, `routeUpdateAt`, `routeCreatedAt`, `nonRangerOriginated`, `shapeOriginator`
12. **`ROUTE_DEL`** (`RouteDeleteLegacyMessageAPI`):
    `action`, `routeGuid`
13. **`JM` / `JUMP_MASTER`** (`JumpMasterLegacyMessageAPI`):
    `action`, `jumpGuid`, `jumpName`, `reporterGuid`, `jumpOriginatorGuid`, `jumpType`, `jumpAtAGL`, `openAtAGL`, `kFactor`, `forwardThrowInMeters`, `aircraftCourseInDegrees`, `safeFactorAssembly`, `safeFactorLanding`, `numberOfElements`, `windDataInputMode`, `windDataTimestampIsoUtc`, `jumpWaypoints` (`[{x,y,z}]`), `nonRangerOriginated`
14. **`JMD` / `JUMP_MASTER_DELETE`** (`JumpMasterDeleteLegacyMessageAPI`):
    `action`, `id`
15. **`BIOMETRICS`** (`BiometricsLegacyMessageAPI`):
    `action`, `ownerGuid`, `timestamp`, `staleAt`, `expiresAt`, `heartRateVal`, `heartRateVariability`, `hrIsValid`, `respiratoryRateVal`, `rrIsValid`, `skinTemperature`, `coreTemperature`, `tempQuality`, `tempHrState`, `bloodOxygenPercentage`, `sensorName`
