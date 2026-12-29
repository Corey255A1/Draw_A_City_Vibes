# Coloring City

Print a coloring sheet of a cartoon vehicle, color it in, and scan it with a phone or webcam. Your drawing becomes a 3D vehicle that joins a busy cartoon city, and you can follow it around.

Vehicles: car, truck, bus, plane, helicopter and hot air balloon.

## Run it

You need Node 22 or newer.

```bash
npm install
npm run build
npm start
```

Open <http://localhost:8642/> on the computer or TV that shows the city.

## Make a vehicle

1. **Print:** choose **Print sheets** (or open <http://localhost:8642/print.html>) to view the sheets and print one or all. You can also print [all six as a PDF](printable/coloring-sheets.pdf). Use US Letter paper, landscape, at 100% scale.
2. **Color:** bright markers and crayons work best. Keep the square code and the four corner circles clean.
3. **Scan:** point your phone at the QR code on the city screen, or choose **Scan** to use this computer's webcam. Get the whole page in view, including all four corner circles.
4. **Send:** check the 3D preview, then send it to the city.

Up to 24 vehicles are out at once. After that the oldest one parks in the gallery, where you can bring it back.

## Drive one yourself

Click a vehicle, or pick it in the gallery, then choose **Drive**.

- **With a phone:** scan the QR code that appears. You get a joystick and buttons, and the big screen shows the view from behind your vehicle. No certificate warning this time. After sending a new sheet you can also choose **Drive it with this phone**.
- **On this screen:** choose **Drive on this screen**. Use the arrow keys, `Shift` for turbo, `H` to honk, and `E` / `Q` to go up and down in the helicopter and balloon. Touch screens get a joystick.

Up to four people can drive at once with phones, each in their own part of the screen. When you stop, the vehicle carries on by itself.

## In your room (augmented reality)

Put the city on your table or floor and bring your drawings into it. Needs Chrome on an Android phone with ARCore, or a Meta Quest headset. iPhones cannot do this.

On the device, open `https://<computer address>:8643/ar.html` (accept the certificate warning once), then choose **Start AR**.

1. **Set it down:** aim at a table or the floor, then tap (headset: pinch or trigger).
2. **Arrange:** drag to move the city. Use two fingers or two hands to turn and resize it. **Move city** picks it up again.
3. **Bring in a drawing:**
   - **Android:** choose **Scan a sheet** and point at your colored page. The vehicle rises out of the paper and flies into town. Print at 100% scale, or it will be placed at the wrong distance.
   - **Quest:** choose **Set sheet spot** and point at where your sheet lies. Then scan with a phone as usual: the vehicle rises from that spot.
4. **Play:** tap a vehicle to meet it, then **Drive**. Phones get an on-screen joystick; Quest uses the thumbsticks.

## Scanning with a phone

The phone must be on the same Wi-Fi as the computer.

- **Security warning:** browsers only allow the camera on secure pages, and this app makes its own certificate. The phone will warn you the first time. Choose **Advanced** (or **Show details**), then continue.
- **Can't get past the warning?** Open `http://<computer address>:8642/scan.html` and take a photo instead of using the live camera.
- **Page does not open?** The computer's firewall may be blocking it. On Fedora:
  ```bash
  sudo firewall-cmd --add-port=8643/tcp --add-port=8642/tcp
  ```
- **Wrong address in the QR code?** Start with `LAN_IP=192.168.1.20 npm start`, using the computer's own address.

## Privacy

Everything stays on your computer, in the `data` folder. There is no login: **anyone on the same Wi-Fi can see, add and delete vehicles.** Do not put it on the open internet.

## Settings

Set these before `npm start`, for example `HTTPS_PORT=9443 npm start`.

| Name | Default | What it does |
|---|---|---|
| `HTTPS_PORT` | 8643 | Port for phones |
| `HTTP_PORT` | 8642 | Port for this computer |
| `DATA_DIR` | `data` | Where creations and the certificate are kept |
| `LAN_IP` | found automatically | Address used in the phone QR code |
| `SCAN_URL` | none | Full address for the phone QR code, if it needs to be something else |

## Without a server

`npm run build` makes a `dist` folder that works on any static web host. Each device then keeps its own city, saved in that browser. The live camera needs the site to be on HTTPS. Vehicles can be driven on the same screen, but not from another phone.

Pushing to `main` publishes this version to GitHub Pages (turn it on once: **Settings > Pages > Source: GitHub Actions**).

## Development

| Command | What it does |
|---|---|
| `npm run dev` | Development server on <https://localhost:5173/>. `DEV_HTTP=1` turns HTTPS off |
| `npm test` | Unit tests |
| `npm run test:e2e` | Browser tests for the city, server and saving. Run `npx playwright install chromium` once first |
| `npx playwright test -c e2e/scan.config.ts` | Browser tests for the scanner and print page |
| `npm run assets` | Rebuilds the vehicles and their sheets with Blender (Flatpak, 5.1) |

To rebuild only some vehicles, name them: `npm run assets -- --only car,bus`.

To rebuild the buildings and street props:

```bash
flatpak run --filesystem=$PWD org.blender.Blender -b --factory-startup \
  --python $PWD/tools/blender/city/build_city.py -- --out $PWD/public/assets/city
```

If a model's sheet layout changes, sheets that are already printed will no longer match it. Print new ones.

How the parts fit together: [docs/CONTRACTS.md](docs/CONTRACTS.md).
