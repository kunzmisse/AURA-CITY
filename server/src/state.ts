import { MapSchema, Schema, type } from "@colyseus/schema";

export class PlayerState extends Schema {
  @type("string") userId = "";
  @type("string") username = "";
  @type("number") x = 0;
  @type("number") y = 0;
  @type("number") z = 0;
  @type("number") rotation = 0;
  @type("boolean") moving = false;
  @type("boolean") running = false;
  @type("boolean") driving = false;
  @type("number") vehicleX = 3;
  @type("number") vehicleZ = 3;
  @type("number") vehicleRotation = 0;
  @type("number") vehicleModel = 0;
  @type("string") gender = "male";
  @type("number") age = 25;
  @type("string") vehicleId = "";
  @type("string") skinTone = "#c88962";
  @type("string") outfitColor = "#263b58";
  @type("string") pantsColor = "#202a3a";
  @type("string") shoeColor = "#f1f1ed";
  @type("string") hairColor = "#29202a";
  @type("string") hair = "short";
  @type("string") outfitStyle = "streetwear";
}
export class WorldState extends Schema {
  @type({ map: PlayerState }) players = new MapSchema<PlayerState>();
}
