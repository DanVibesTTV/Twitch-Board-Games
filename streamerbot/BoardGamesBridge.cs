// Twitch Board Games — Streamer.bot bridge action
// ------------------------------------------------
// Paste this whole file into an "Execute C# Code" sub-action of an action named
//   BoardGames · Bridge
// (no trigger needed — the overlay runs it over the WebSocket server).
//
// The overlay passes an `op` argument plus op-specific arguments:
//   op = chat              message
//   op = whisper           user, message
//   op = predictionCreate  title, outcomes ("a|b|c", 2–10), seconds
//   op = predictionLock
//   op = predictionCancel
//   op = alert             alertKey, alertVars ("game|gameName|…"), plus one argument per variable
//
// Alerts fire Streamer.bot custom triggers ("Stream Board Games" in the trigger menu:
// Custom → Stream Board Games). Turn on "Precompile on application start" for this
// sub-action so the triggers are registered when Streamer.bot starts.
// Resolving is done by the second action, "BoardGames · Resolve", using the
// built-in "Resolve Last Prediction" sub-action (see docs/STREAMERBOT.md).

using System;
using System.Collections.Generic;
// No System.Linq on purpose: Streamer.bot doesn't reference System.Core by default.

public class CPHInline
{
    // Registers one custom trigger per alert (see core/alert-list.js and docs/ALERTS.md).
    public void Init()
    {
        Register("Game Lobby Opened", "lobby_opened", new[] { "Stream Board Games" });
        Register("Player Joined", "player_joined", new[] { "Stream Board Games" });
        Register("Game Started", "game_started", new[] { "Stream Board Games" });
        Register("Game Ended", "game_ended", new[] { "Stream Board Games" });
        Register("Game Stopped", "game_stopped", new[] { "Stream Board Games" });
        Register("Question Started", "trivia_question", new[] { "Stream Board Games", "Trivia Champ" });
        Register("Question Answered", "trivia_answered", new[] { "Stream Board Games", "Trivia Champ" });
        Register("Correct Answer", "trivia_correct", new[] { "Stream Board Games", "Trivia Champ" });
        Register("Wrong Answer", "trivia_wrong", new[] { "Stream Board Games", "Trivia Champ" });
        Register("Wedge Won", "trivia_wedge", new[] { "Stream Board Games", "Trivia Champ" });
        Register("All In", "holdem_all_in", new[] { "Stream Board Games", "Texas Hold 'em" });
        Register("Hand Won", "holdem_hand_won", new[] { "Stream Board Games", "Texas Hold 'em" });
        Register("Player Out", "holdem_player_out", new[] { "Stream Board Games", "Texas Hold 'em" });
        Register("Blackjack!", "blackjack_blackjack", new[] { "Stream Board Games", "Neon Blackjack" });
        Register("Big Win", "blackjack_big_win", new[] { "Stream Board Games", "Neon Blackjack" });
        Register("Dealer Busts", "blackjack_dealer_bust", new[] { "Stream Board Games", "Neon Blackjack" });
        Register("Player Out", "blackjack_player_out", new[] { "Stream Board Games", "Neon Blackjack" });
        Register("Capture", "chess_capture", new[] { "Stream Board Games", "Neon Chess" });
        Register("Check", "chess_check", new[] { "Stream Board Games", "Neon Chess" });
        Register("Promotion", "chess_promotion", new[] { "Stream Board Games", "Neon Chess" });
        Register("Round Started (prompt card)", "shit_round_started", new[] { "Stream Board Games", "S.H.I.T." });
        Register("Answer Revealed", "shit_answer", new[] { "Stream Board Games", "S.H.I.T." });
        Register("Round Won", "shit_round_won", new[] { "Stream Board Games", "S.H.I.T." });
    }

    private void Register(string title, string key, string[] categories)
    {
        CPH.RegisterCustomTrigger(title, "boardgames_" + key, categories);
    }

    public bool Execute()
    {
        string op = Arg("op");
        switch (op)
        {
            case "chat":
                CPH.SendMessage(Arg("message"), true);
                break;

            case "whisper":
                CPH.SendWhisper(Arg("user"), Arg("message"), true);
                break;

            case "predictionCreate":
            {
                List<string> outcomes = new List<string>();
                foreach (string part in Arg("outcomes").Split('|'))
                {
                    string title = part.Trim();
                    if (title.Length > 0 && outcomes.Count < 10) outcomes.Add(title);
                }
                if (outcomes.Count < 2)
                {
                    CPH.LogWarn("[BoardGames] prediction needs at least 2 outcomes");
                    return false;
                }
                int seconds;
                if (!int.TryParse(Arg("seconds"), out seconds)) seconds = 60;
                seconds = Math.Max(30, Math.Min(1800, seconds));
                string id = CPH.TwitchPredictionCreate(Arg("title"), outcomes, seconds);
                CPH.SetGlobalVar("boardGamesPredictionId", id ?? "", false);
                break;
            }

            case "predictionLock":
                if (PredictionId() != "") CPH.TwitchPredictionLock(PredictionId());
                break;

            case "predictionCancel":
                if (PredictionId() != "") CPH.TwitchPredictionCancel(PredictionId());
                CPH.SetGlobalVar("boardGamesPredictionId", "", false);
                break;

            case "alert":
            {
                // Only the alert's own variables travel on, under their own names.
                Dictionary<string, object> vars = new Dictionary<string, object>();
                foreach (string name in Arg("alertVars").Split('|'))
                {
                    if (name.Length > 0) vars[name] = Arg(name);
                }
                CPH.TriggerCodeEvent("boardgames_" + Arg("alertKey"), vars);
                break;
            }

            default:
                CPH.LogWarn("[BoardGames] unknown op '" + op + "'");
                return false;
        }
        return true;
    }

    // Arguments from the WebSocket can arrive as strings or numbers — read everything as text.
    private string Arg(string key)
    {
        object value;
        return CPH.TryGetArg(key, out value) && value != null ? value.ToString() : "";
    }

    private string PredictionId()
    {
        return CPH.GetGlobalVar<string>("boardGamesPredictionId", false) ?? "";
    }
}
