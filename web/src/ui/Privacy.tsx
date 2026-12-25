import { Page } from "./Page";

export const Privacy = () => (
  <Page title="Privacy">
    <p>Race Ahead has no accounts, cookies, ads or visitor tracking. You can race without sending anything.</p>
    <h2>Kept on your device</h2>
    <p>Your settings, your best laps, the track you made, your player name and a random key that marks your laps as yours. Clearing the site's data, or removing the app, deletes them.</p>
    <h2>Sent when you finish a time trial</h2>
    <p>The lap, as a recording of your steering and pedals, with your car, your player name and your key. The server stores the key only in scrambled form. Names are made from fixed word lists, so nobody can type one. Laps with steering help or slower speed are not sent.</p>
    <p>Laps on the leaderboards can be seen by everyone. Laps on daily tracks are deleted after 30 days, except the ten fastest. Laps on shared tracks are deleted after 30 days.</p>
    <h2>Sent when you describe a track</h2>
    <p>Common words are read on your device. If you use others, the text goes to the server, which may pass it to an AI service through OpenRouter. It asks only for services that say they do not collect what they are sent. The server does not store or log the text. Leave out anything personal.</p>
    <h2>Your network address</h2>
    <p>The server uses it for a short time to stop floods of requests. It does not store or log it. The companies that host the game, Vercel, Render and Neon, handle the connection and may keep technical logs of their own.</p>
    <h2>Motion, sound and vibration</h2>
    <p>Tilt readings steer the car and are used only on your device.</p>
    <h2>Deleting your laps</h2>
    <p>Open Leaderboard and choose “Delete my laps”. They are removed from the server and from your device. Do this before you clear the site's data, because the key is needed to find them.</p>
    <p>Questions: <a href="https://github.com/sagarneeli" target="_blank" rel="noopener">github.com/sagarneeli</a></p>
  </Page>
);
