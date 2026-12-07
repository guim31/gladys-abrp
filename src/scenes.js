// -----------------------------------------------------------------------------
// Scene actions (manifest `scene_actions`): keys permanent once published.
//
// `send_car_data` is the way in: Gladys gives an integration no access to the
// other devices, so a scene reads the values of the car (TeslaMate, Tesla,
// Renault, a charger…) and passes them as scene variables in the fields.
// `get_next_charge` reads the charge goal of the active ABRP plan back.
// -----------------------------------------------------------------------------

export const SCENE_ACTIONS = {
  send_car_data: (hub, { fields = {} }) => hub.update(fields),
  get_next_charge: (hub, { fields = {} }) => hub.nextCharge(fields),
};
