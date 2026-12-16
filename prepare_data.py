"""Prépare les données du site à partir des fichiers bruts.

Entrée : data/raw/ (téléchargé à la main, voir README)
Sortie : web/data/, trois sources, une même règle (voir README, « Règles communes ») :

  atp_matches.csv              archive ATP : un match par ligne, stats de service du vainqueur (w_) et du perdant (l_)
  charting_matches.csv         Match Charting : un match noté par ligne
  charting_points.csv          Match Charting : un point par ligne, codes de frappe bruts
  charting_<stat>.csv          Match Charting : les 16 tableaux de stats, une ligne par match, joueur et ligne du tableau
  slam_matches.csv             point par point des Grands Chelems : un match par ligne
  slam_points.csv              point par point des Grands Chelems : un point par ligne (vitesse, échange, distance...)
  charting_player_info.csv     Match Charting : identifiant ATP, pays et classement de chaque joueur noté
  player_photos.csv            photo de chaque joueur (Wikimedia Commons), vignettes dans web/img/players/
  player_rankings.csv          classement ATP mois par mois des joueurs de l'onglet Joueurs (au moins 50 matchs)
  country_surface.csv          par pays : matchs joués et gagnés par ses joueurs sur chaque surface
  year_top10.csv               top 10 du classement ATP de fin d'année, 1991-2025, avec le pays de chaque joueur

Lancer depuis la racine du dépôt :  python prepare_data.py
"""
import json
import re
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

import pandas as pd

RAW = Path("data/raw")
SACKMANN = RAW / "tennis-sackmann-archive" / "atp"
SLAM = RAW / "tennis-sackmann-archive" / "slam_pointbypoint"
CHARTING = RAW / "tennis_MatchChartingProject"
OUT = Path("web/data")

FIRST_YEAR = 1991          # pas de statistiques de match ATP avant 1991
SURFACES = ["Hard", "Clay", "Grass", "Carpet"]
SLAM_SURFACE = {"ausopen": "Hard", "frenchopen": "Clay", "wimbledon": "Grass", "usopen": "Hard"}
SLAM_NAME = {"ausopen": "Australian Open", "frenchopen": "Roland Garros",
             "wimbledon": "Wimbledon", "usopen": "US Open"}
LEVELS = {"G": "Grand Chelem", "M": "Masters 1000", "F": "Masters Cup",
          "A": "ATP 250/500", "D": "Coupe Davis", "O": "Jeux olympiques"}

SERVE_STATS = ["ace", "df", "svpt", "1stIn", "1stWon", "2ndWon", "SvGms", "bpSaved", "bpFaced"]

# Les 16 tableaux de stats du Match Charting Project, tous gardés en entier.
CHARTING_STATS = ["Overview", "ServeBasics", "ServeDirection", "ServeInfluence", "SvBreakTotal",
                  "SvBreakSplit", "KeyPointsServe", "KeyPointsReturn", "ReturnOutcomes", "ReturnDepth",
                  "Rally", "ShotTypes", "ShotDirection", "ShotDirOutcomes", "NetPoints", "SnV"]


def snake(name: str) -> str:
    """'ServeDirection' -> 'serve_direction', 'won_1+' -> 'won_1plus'."""
    name = name.replace("+", "plus")
    return re.sub(r"(?<=[a-z0-9])(?=[A-Z])", "_", name).lower()


def side(is_winner: pd.Series) -> pd.Series:
    """'w' pour le vainqueur du match, 'l' pour le perdant."""
    return is_winner.map({True: "w", False: "l"})


def to_int(df: pd.DataFrame, cols) -> pd.DataFrame:
    """Entiers avec valeurs manquantes possibles (6 et non 6.0 dans le CSV)."""
    for c in cols:
        df[c] = pd.to_numeric(df[c], errors="coerce").round().astype("Int64")
    return df


def complete(sets_won_by_last_point_winner: pd.Series, best_of: pd.Series) -> pd.Series:
    """Vrai si le gagnant du dernier point avait déjà tous les sets sauf un : match allé au bout."""
    return sets_won_by_last_point_winner == best_of // 2


# ---------------------------------------------------------------------------
# 1. Archive ATP (Sackmann)
# ---------------------------------------------------------------------------

def coherent(df: pd.DataFrame, p: str) -> pd.Series:
    """Vrai si les statistiques de service du joueur `p` ('w' ou 'l') sont cohérentes entre elles."""
    return ((df[f"{p}_1stIn"] <= df[f"{p}_svpt"])
            & (df[f"{p}_1stWon"] <= df[f"{p}_1stIn"])
            & (df[f"{p}_2ndWon"] <= df[f"{p}_svpt"] - df[f"{p}_1stIn"] - df[f"{p}_df"])
            & (df[f"{p}_bpSaved"] <= df[f"{p}_bpFaced"]))


def prepare_atp_matches() -> pd.DataFrame:
    files = sorted(f for f in SACKMANN.glob("atp_matches_[0-9][0-9][0-9][0-9].csv")
                   if int(f.stem[-4:]) >= FIRST_YEAR)
    df = pd.concat((pd.read_csv(f, low_memory=False) for f in files), ignore_index=True)

    # Règle commune : seulement les matchs joués jusqu'au bout.
    score = df["score"].astype(str)
    df = df[~score.str.contains("W/O|Walkover|DEF|RET|unfinished", case=False)]
    df = df.dropna(subset=["w_svpt", "l_svpt", "surface"])
    df = df[(df["w_svpt"] > 0) & (df["l_svpt"] > 0)]
    df = df[coherent(df, "w") & coherent(df, "l")]   # 8 lignes aux stats impossibles

    df["date"] = pd.to_datetime(df["tourney_date"].astype(int).astype(str), format="%Y%m%d")
    df["level"] = df["tourney_level"].map(LEVELS)
    keep = {"tourney_id": "tourney_id", "date": "date", "tourney_name": "tournament", "level": "level",
            "surface": "surface", "round": "round", "best_of": "best_of", "minutes": "minutes",
            "score": "score"}
    for s, p in [("winner", "w"), ("loser", "l")]:
        for col in ["id", "name", "rank", "rank_points", "seed", "entry", "age", "ht", "hand", "ioc"]:
            keep[f"{s}_{col}"] = f"{p}_{col}"
    for p in "wl":
        for col in SERVE_STATS:
            keep[f"{p}_{col}"] = f"{p}_{snake(col)}"

    df = df[list(keep)].rename(columns=keep).sort_values(["date", "tourney_id"]).reset_index(drop=True)
    df.insert(0, "match_id", df.index + 1)
    df["date"] = df["date"].dt.strftime("%Y-%m-%d")
    df["score"] = df["score"].str.strip()
    df["w_age"] = df["w_age"].round(1)
    df["l_age"] = df["l_age"].round(1)
    ints = [f"{p}_{c}" for p in "wl" for c in ["rank", "rank_points", "seed", "ht"]] + ["minutes"]
    ints += [c for c in df.columns if c[:2] in ("w_", "l_") and c[2:] in map(snake, SERVE_STATS)]
    return to_int(df, ints)


# ---------------------------------------------------------------------------
# 2. Match Charting Project (hommes)
# ---------------------------------------------------------------------------

def prepare_charting() -> dict:
    # Points : on lit tout, une fois.
    pts = pd.concat((pd.read_csv(f, encoding_errors="replace", low_memory=False)
                     for f in sorted(CHARTING.glob("charting-m-points-*.csv"))), ignore_index=True)
    pts = pts.drop_duplicates(["match_id", "Pt"]).sort_values(["match_id", "Pt"])
    last = pts.groupby("match_id").last()

    m = pd.read_csv(CHARTING / "charting-m-matches.csv", encoding_errors="replace", low_memory=False)
    m = m.drop_duplicates("match_id").set_index("match_id")
    m = m[m["Surface"].isin(SURFACES)]     # écarte aussi deux lignes décalées
    m["best_of"] = pd.to_numeric(m["Best of"], errors="coerce")
    m = m[m["best_of"].isin([3, 5])].join(last[["Set1", "Set2", "PtWinner"]], how="inner")

    # Vainqueur = gagnant du dernier point, si le match a été noté jusqu'au bout.
    p1_won = m["PtWinner"] == 1               # Player 1 est celui qui sert le premier point
    sets_last = m["Set1"].where(p1_won, m["Set2"])
    m = m[complete(sets_last, m["best_of"])].copy()
    p1_won = p1_won[m.index]
    m["date"] = pd.to_datetime(m["Date"].astype(str), format="%Y%m%d", errors="coerce")
    m = m.dropna(subset=["date"]).sort_values(["date"]).copy()
    m["id"] = range(1, len(m) + 1)
    p1_won = p1_won[m.index]

    def pick(a, b):
        return m[a].where(p1_won, m[b]).values, m[b].where(p1_won, m[a]).values

    w_name, l_name = pick("Player 1", "Player 2")
    w_hand, l_hand = pick("Pl 1 hand", "Pl 2 hand")
    matches = pd.DataFrame({
        "match_id": m["id"].values,
        "date": m["date"].dt.strftime("%Y-%m-%d").values,
        "tournament": m["Tournament"].values, "round": m["Round"].values,
        "surface": m["Surface"].values, "best_of": m["best_of"].astype(int).values,
        "court": m["Court"].values, "umpire": m["Umpire"].values,
        "w_name": w_name, "l_name": l_name, "w_hand": w_hand, "l_hand": l_hand,
        "first_server": side(p1_won).values,
    })
    ids = m["id"]                              # match_id texte -> entier
    p1_is_w = p1_won                           # indexé par match_id texte
    name_side = pd.concat([
        pd.DataFrame({"match_id": m.index, "player": w_name, "side": "w"}),
        pd.DataFrame({"match_id": m.index, "player": l_name, "side": "l"})])

    # Points, du point de vue vainqueur / perdant.
    pts = pts[pts["match_id"].isin(ids.index)].copy()
    w1 = pts["match_id"].map(p1_is_w)
    points = pd.DataFrame({
        "match_id": pts["match_id"].map(ids).values,
        "pt": pts["Pt"].values,
        "w_sets": pts["Set1"].where(w1, pts["Set2"]).values,
        "l_sets": pts["Set2"].where(w1, pts["Set1"]).values,
        "w_games": pts["Gm1"].where(w1, pts["Gm2"]).values,
        "l_games": pts["Gm2"].where(w1, pts["Gm1"]).values,
        "score": pts["Pts"].values,                  # score du jeu, serveur d'abord
        "tiebreak_set": pts["TbSet"].astype(str).str.lower().isin(["true", "1"]).astype(int).values,
        "server": side((pts["Svr"] == 1) == w1).values,
        "first": pts["1st"].values, "second": pts["2nd"].values,
        "point_winner": side((pts["PtWinner"] == 1) == w1).values,
    })
    points = to_int(points, ["w_sets", "l_sets", "w_games", "l_games"])
    out = {"charting_matches": matches, "charting_points": points.sort_values(["match_id", "pt"])}

    # Tableaux de stats : on garde toutes les lignes et toutes les colonnes.
    for name in CHARTING_STATS:
        s = pd.read_csv(CHARTING / f"charting-m-stats-{name}.csv", encoding_errors="replace")
        s = s[s["match_id"].isin(ids.index)].rename(columns={"set": "row"})
        if name == "Rally":
            # Lignes « 1-3 », « 4-6-1 »... : longueur d'échange, puis éventuellement le serveur
            # (-1 / -2). pl1 est le joueur de la colonne `server`, pl2 celui de `returner`.
            s = s.merge(name_side.rename(columns={"player": "server", "side": "pl1_side"}),
                        on=["match_id", "server"])
            parts = s["row"].astype(str).str.extract(r"^(Total|1-3|4-6|7-9|10)(?:-([12]))?$")
            s["row"] = parts[0]
            s["server"] = parts[1].map({"1": "pl1", "2": "pl1"}).fillna("all")
            s.loc[s["server"] == "pl1", "server"] = s["pl1_side"]   # le serveur est pl1 sur ces lignes
            s = s.drop_duplicates(["match_id", "server", "row"])
            pl1_w = s["pl1_side"] == "w"
            for stat in ["won", "winners", "forced", "unforced"]:
                a, b = s[f"pl1_{stat}"], s[f"pl2_{stat}"]
                s[f"w_{stat}"], s[f"l_{stat}"] = a.where(pl1_w, b), b.where(pl1_w, a)
            s = s[["match_id", "server", "row", "pts"] + [f"{p}_{x}" for p in "wl"
                                                       for x in ["won", "winners", "forced", "unforced"]]]
            key = ["match_id", "server", "row"]
        else:
            s = s.merge(name_side, on=["match_id", "player"]).drop(columns="player") \
                 .rename(columns={"side": "player"})
            s = s.drop_duplicates(["match_id", "player", "row"])   # quelques matchs saisis deux fois
            key = ["match_id", "player", "row"]
        s["match_id"] = s["match_id"].map(ids)
        s = s.rename(columns=snake)
        s = s[key + [c for c in s.columns if c not in key]].sort_values(key)
        values = [c for c in s.columns if c not in key]
        # Seul ServeInfluence donne des pourcentages (« 68.8% ») et non des comptes : on les garde en
        # proportion entre 0 et 1, faute de pouvoir retrouver les comptes.
        pct = [c for c in values if s[c].astype(str).str.endswith("%").any()]
        for c in pct:
            s[c] = (pd.to_numeric(s[c].astype(str).str.rstrip("%"), errors="coerce") / 100).round(3)
        out[f"charting_{snake(name)}"] = to_int(s, [c for c in values if c not in pct])
    return out


# ---------------------------------------------------------------------------
# 3. Point par point des Grands Chelems (archive Sackmann, 2011-2024)
# ---------------------------------------------------------------------------

SLAM_POINT_COLS = {"ElapsedTime": "elapsed", "SetNo": "set_no", "GameNo": "game_no",
                   "PointNumber": "pt", "ServeNumber": "serve_no", "ServeIndicator": "serve_indicator",
                   "Speed_KMH": "speed_kmh", "RallyCount": "rally_count", "Rally": "rally",
                   "ServeWidth": "serve_width", "ServeDepth": "serve_depth", "ReturnDepth": "return_depth",
                   "WinnerShotType": "winner_shot_type", "WinnerType": "winner_type"}
SLAM_SIDE_COLS = {"Ace": "ace", "DoubleFault": "df", "Winner": "winner", "UnfErr": "unforced",
                  "ForcedError": "forced", "NetPoint": "net", "NetPointWon": "net_won",
                  "BreakPoint": "bp", "BreakPointWon": "bp_won", "DistanceRun": "dist_run",
                  "GamesWon": "games", "Score": "score"}


def prepare_slam() -> dict:
    matches, points = [], []
    for mf in sorted(SLAM.glob("*-matches.csv")):
        if mf.stem.count("-") != 2:          # écarte doubles et mixtes
            continue
        pf = mf.with_name(mf.name.replace("-matches", "-points"))
        m = pd.read_csv(mf, encoding_errors="replace")
        m = m[m["match_num"].astype(str).str.match(r"^1\d{3}$")]   # 1xxx = simple messieurs
        p = pd.read_csv(pf, encoding_errors="replace", low_memory=False)
        p = p[p["match_id"].isin(m["match_id"])]
        p = p[pd.to_numeric(p["PointWinner"], errors="coerce").isin([1, 2])]
        p["PointNumber"] = pd.to_numeric(p["PointNumber"], errors="coerce")
        p = p.dropna(subset=["PointNumber"]).sort_values(["match_id", "PointNumber"])
        m["file"] = mf.stem.replace("-matches", "")
        matches.append(m)
        points.append(p)
    m = pd.concat(matches, ignore_index=True)
    p = pd.concat(points, ignore_index=True)

    # Vainqueur = joueur qui a gagné 3 sets (SetWinner vaut 1 ou 2 au point qui termine un set).
    sets = p[pd.to_numeric(p["SetWinner"], errors="coerce").isin([1, 2])] \
        .groupby(["match_id", "SetWinner"]).size().unstack(fill_value=0)
    sets.columns = [int(c) for c in sets.columns]
    m = m.set_index("match_id").join(sets, how="inner")
    m = m[(m[1] == 3) ^ (m[2] == 3)].copy()      # matchs allés au bout
    p1_won = m[1] == 3
    m["slam_key"] = m["slam"]
    m = m.sort_values(["year", "slam_key", "match_num"])
    m["id"] = range(1, len(m) + 1)
    p1_won = p1_won[m.index]

    def pick(a, b):
        return m[a].where(p1_won, m[b]).values, m[b].where(p1_won, m[a]).values

    w_name, l_name = pick("player1", "player2")
    w_ioc, l_ioc = pick("nation1", "nation2")
    slam_matches = pd.DataFrame({
        "match_id": m["id"].values, "year": m["year"].values,
        "tournament": m["slam"].map(SLAM_NAME).values, "surface": m["slam"].map(SLAM_SURFACE).values,
        "round": m["round"].values, "match_num": m["match_num"].values, "court": m["court_name"].values,
        "w_name": w_name, "l_name": l_name, "w_ioc": w_ioc, "l_ioc": l_ioc,
    })

    p = p[p["match_id"].isin(m.index)].copy()
    w1 = p["match_id"].map(p1_won)
    out = pd.DataFrame({"match_id": p["match_id"].map(m["id"]).values})
    for raw, new in SLAM_POINT_COLS.items():
        out[new] = p[raw].values if raw in p.columns else pd.NA
    out["server"] = side((pd.to_numeric(p["PointServer"]) == 1) == w1).values
    out["point_winner"] = side((pd.to_numeric(p["PointWinner"]) == 1) == w1).values
    for raw, new in SLAM_SIDE_COLS.items():
        a, b = p.get(f"P1{raw}"), p.get(f"P2{raw}")
        if a is None:
            out[f"w_{new}"] = out[f"l_{new}"] = pd.NA
            continue
        out[f"w_{new}"] = a.where(w1, b).values
        out[f"l_{new}"] = b.where(w1, a).values
    # Longueur d'échange : « Rally » dans les premiers fichiers, « RallyCount » ensuite.
    out["rally_count"] = pd.to_numeric(out["rally_count"], errors="coerce") \
        .fillna(pd.to_numeric(out.pop("rally"), errors="coerce"))
    out["serve_no"] = out.pop("serve_indicator")      # 1re ou 2e balle, renseigné partout
    out = out.drop(columns=["winner_type"])            # rempli à 1 % seulement
    out["speed_kmh"] = pd.to_numeric(out["speed_kmh"], errors="coerce").replace(0, pd.NA)  # 0 = non mesuré
    for c in ["serve_width", "serve_depth", "return_depth", "winner_shot_type"]:
        out[c] = out[c].replace({"0": pd.NA, 0: pd.NA})
    for c in ["w_dist_run", "l_dist_run"]:
        out[c] = pd.to_numeric(out[c], errors="coerce").round(1).replace(0, pd.NA)
    out = out.drop(columns=[c for c in out.columns if out[c].isna().all()])
    ints = [c for c in out.columns if c in ("pt", "set_no", "game_no", "serve_no", "speed_kmh", "rally_count")
            or (c[:2] in ("w_", "l_") and c[2:] in ("ace", "df", "winner", "unforced", "forced", "net",
                                                     "net_won", "bp", "bp_won", "games"))]
    out = to_int(out, ints)
    return {"slam_matches": slam_matches, "slam_points": out.sort_values(["match_id", "pt"])}


# ---------------------------------------------------------------------------
# 4. Tables ajoutées pour une vue (n'en modifient aucune autre)
# ---------------------------------------------------------------------------

def prepare_charting_player_info(matches: pd.DataFrame) -> pd.DataFrame:
    """charting_player_info.csv : pour chaque match noté et chaque joueur (`player` = w / l),
    son identifiant ATP, son pays et son classement ATP à la date du match.

    Le Match Charting ne donne que les noms : on les retrouve dans le fichier des joueurs de l'archive
    ATP (« prénom nom »). Pour un nom porté par plusieurs joueurs, on garde le plus souvent classé.
    Le classement est le dernier publié dans les 60 jours avant le match (fichiers atp_rankings_*).
    """
    players = pd.read_csv(SACKMANN / "atp_players.csv", encoding_errors="replace", low_memory=False)
    ranks = pd.concat((pd.read_csv(f) for f in sorted(SACKMANN.glob("atp_rankings_*.csv"))),
                      ignore_index=True).drop_duplicates(["ranking_date", "player"])
    players["name"] = (players["name_first"].fillna("") + " " + players["name_last"].fillna("")).str.strip()
    players["n_ranks"] = players["player_id"].map(ranks["player"].value_counts()).fillna(0)
    players = players.sort_values("n_ranks", ascending=False).drop_duplicates("name").set_index("name")
    ranks["date"] = pd.to_datetime(ranks["ranking_date"].astype(str), format="%Y%m%d")
    ranks = ranks.sort_values("date")

    rows = []
    for p in "wl":
        d = pd.DataFrame({"match_id": matches["match_id"], "player": p,
                          "date": pd.to_datetime(matches["date"]),
                          "atp_id": matches[f"{p}_name"].map(players["player_id"]),
                          "ioc": matches[f"{p}_name"].map(players["ioc"])})
        known = d.dropna(subset=["atp_id"]).astype({"atp_id": int}).sort_values("date")
        r = pd.merge_asof(known, ranks[["date", "player", "rank"]].rename(columns={"player": "atp_id"}),
                          on="date", by="atp_id", direction="backward", tolerance=pd.Timedelta(days=60))
        rows.append(d.merge(r[["match_id", "rank"]], on="match_id", how="left"))
    out = pd.concat(rows, ignore_index=True).drop(columns="date")
    return to_int(out, ["atp_id", "rank"]).sort_values(["match_id", "player"])


RANK_MIN_MATCHES = 50       # tous les joueurs affichables dans l'onglet Joueurs (au moins 50 matchs)
RANK_MAX_GAP_DAYS = 183     # au-delà de 6 mois sans classement publié, on le considère inconnu
                            # (6 mois couvrent le gel du classement ATP de mars à août 2020)


def prepare_player_rankings(atp_matches: pd.DataFrame) -> pd.DataFrame:
    """player_rankings.csv : classement ATP de chaque joueur de la fiche, mois par mois.

    Une ligne par joueur et par mois (`month` = AAAA-MM), du mois de son premier match à celui de son
    dernier match dans atp_matches.csv. Classement du mois = le meilleur publié dans le mois (fichiers
    atp_rankings_*, un par semaine) ; un mois sans publication garde le dernier publié avant lui.
    Il existe même quand le joueur ne joue pas (blessure, pause du circuit en 2020).
    Pas de ligne si aucun classement n'a été publié dans les 6 mois (joueur non classé, ou trou de l'archive).
    """
    players = pd.concat([
        atp_matches[["w_id", "date"]].rename(columns={"w_id": "player_id"}),
        atp_matches[["l_id", "date"]].rename(columns={"l_id": "player_id"})])
    players["date"] = pd.to_datetime(players["date"])
    span = players.groupby("player_id")["date"].agg(["min", "max", "count"])
    span = span[span["count"] >= RANK_MIN_MATCHES]

    ranks = pd.concat((pd.read_csv(f) for f in sorted(SACKMANN.glob("atp_rankings_*.csv"))),
                      ignore_index=True).drop_duplicates(["ranking_date", "player"])
    ranks = ranks[ranks["player"].isin(span.index)]
    ranks["date"] = pd.to_datetime(ranks["ranking_date"].astype(str), format="%Y%m%d")
    ranks = ranks.rename(columns={"player": "player_id"})[["date", "player_id", "rank"]].sort_values("date")

    # une ligne par joueur et par mois de sa carrière, datée du dernier jour du mois
    months = pd.concat(pd.DataFrame({
        "player_id": pid,
        "date": pd.date_range(row["min"].to_period("M").to_timestamp(),
                              row["max"].to_period("M").to_timestamp(), freq="MS") + pd.offsets.MonthEnd(0)})
        for pid, row in span.iterrows()).sort_values("date")
    out = pd.merge_asof(months, ranks, on="date", by="player_id", direction="backward",
                        tolerance=pd.Timedelta(days=RANK_MAX_GAP_DAYS)).dropna(subset=["rank"])
    out["month"] = out["date"].dt.strftime("%Y-%m")
    # meilleur classement publié dans le mois, quand il y en a un (un passage d'une semaine au 1er rang compte)
    ranks["month"] = ranks["date"].dt.strftime("%Y-%m")
    best = ranks.groupby(["player_id", "month"])["rank"].min()
    key = pd.MultiIndex.from_frame(out[["player_id", "month"]])
    out["rank"] = best.reindex(key).fillna(pd.Series(out["rank"].values, index=key)).values
    return to_int(out[["player_id", "month", "rank"]], ["rank"]).sort_values(["player_id", "month"])


# Pays des joueurs (codes CIO de l'archive ATP) -> code ISO 3166 numérique du fond de carte
# (world-atlas, web/data/countries-110m.json) et nom en français. YUG (Yougoslavie) est rattaché à la Serbie.
# Pays trop petits pour le fond de carte au 1:110 M (Barbade, Hong Kong, Monaco) : gardés, sans forme sur la carte.
IOC_COUNTRY = {
    "ALG": ("012", "Algérie"), "ARG": ("032", "Argentine"), "ARM": ("051", "Arménie"), "AUS": ("036", "Australie"),
    "AUT": ("040", "Autriche"), "AZE": ("031", "Azerbaïdjan"), "BAH": ("044", "Bahamas"), "BAR": ("052", "Barbade"),
    "BEL": ("056", "Belgique"), "BEN": ("204", "Bénin"), "BIH": ("070", "Bosnie-Herzégovine"),
    "BLR": ("112", "Biélorussie"), "BOL": ("068", "Bolivie"), "BRA": ("076", "Brésil"), "BUL": ("100", "Bulgarie"),
    "CAN": ("124", "Canada"), "CHI": ("152", "Chili"), "CHN": ("156", "Chine"), "CIV": ("384", "Côte d'Ivoire"),
    "COL": ("170", "Colombie"), "CRC": ("188", "Costa Rica"), "CRO": ("191", "Croatie"), "CYP": ("196", "Chypre"),
    "CZE": ("203", "Tchéquie"), "DEN": ("208", "Danemark"), "DOM": ("214", "République dominicaine"),
    "ECU": ("218", "Équateur"), "EGY": ("818", "Égypte"), "ESA": ("222", "Salvador"), "ESP": ("724", "Espagne"),
    "EST": ("233", "Estonie"), "FIN": ("246", "Finlande"), "FRA": ("250", "France"), "GBR": ("826", "Royaume-Uni"),
    "GEO": ("268", "Géorgie"), "GER": ("276", "Allemagne"), "GRE": ("300", "Grèce"), "GUA": ("320", "Guatemala"),
    "HAI": ("332", "Haïti"), "HKG": ("344", "Hong Kong"), "HUN": ("348", "Hongrie"), "INA": ("360", "Indonésie"),
    "IND": ("356", "Inde"), "IRI": ("364", "Iran"), "IRL": ("372", "Irlande"), "ISR": ("376", "Israël"),
    "ITA": ("380", "Italie"), "JAM": ("388", "Jamaïque"), "JOR": ("400", "Jordanie"), "JPN": ("392", "Japon"),
    "KAZ": ("398", "Kazakhstan"), "KEN": ("404", "Kenya"), "KOR": ("410", "Corée du Sud"), "KUW": ("414", "Koweït"),
    "LAT": ("428", "Lettonie"), "LBN": ("422", "Liban"), "LIB": ("422", "Liban"), "LTU": ("440", "Lituanie"),
    "LUX": ("442", "Luxembourg"), "MAD": ("450", "Madagascar"), "MAR": ("504", "Maroc"), "MAS": ("458", "Malaisie"),
    "MDA": ("498", "Moldavie"), "MEX": ("484", "Mexique"), "MKD": ("807", "Macédoine du Nord"),
    "MON": ("492", "Monaco"), "NED": ("528", "Pays-Bas"), "NGR": ("566", "Nigeria"), "NOR": ("578", "Norvège"),
    "NZL": ("554", "Nouvelle-Zélande"), "PAK": ("586", "Pakistan"), "PAR": ("600", "Paraguay"), "PER": ("604", "Pérou"),
    "PHI": ("608", "Philippines"), "POL": ("616", "Pologne"), "POR": ("620", "Portugal"),
    "PUR": ("630", "Porto Rico"), "QAT": ("634", "Qatar"), "ROU": ("642", "Roumanie"),
    "RSA": ("710", "Afrique du Sud"), "RUS": ("643", "Russie"), "SEN": ("686", "Sénégal"), "SLO": ("705", "Slovénie"),
    "SRB": ("688", "Serbie"), "SRI": ("144", "Sri Lanka"), "SUI": ("756", "Suisse"), "SVK": ("703", "Slovaquie"),
    "SWE": ("752", "Suède"), "TGO": ("768", "Togo"), "TOG": ("768", "Togo"), "THA": ("764", "Thaïlande"),
    "TPE": ("158", "Taïwan"), "TUN": ("788", "Tunisie"), "TUR": ("792", "Turquie"),
    "UAE": ("784", "Émirats arabes unis"), "UKR": ("804", "Ukraine"), "URU": ("858", "Uruguay"),
    "USA": ("840", "États-Unis"), "UZB": ("860", "Ouzbékistan"), "VEN": ("862", "Venezuela"),
    "VIE": ("704", "Viêt Nam"), "YUG": ("688", "Serbie"), "ZIM": ("716", "Zimbabwe"),
}


def prepare_country_surface(atp_matches: pd.DataFrame) -> pd.DataFrame:
    """country_surface.csv : pour chaque pays, matchs joués et gagnés par ses joueurs sur chaque surface.

    Comptes bruts (on divise dans la vue). Les matchs entre deux joueurs du même pays sont retirés :
    ils ajoutent une victoire et une défaite au pays et ne disent rien de lui face aux autres.
    Codes CIO inconnus du tableau IOC_COUNTRY (ex. POC) : écartés.
    """
    m = atp_matches[atp_matches["w_ioc"] != atp_matches["l_ioc"]]
    rows = pd.concat([
        pd.DataFrame({"ioc": m["w_ioc"], "surface": m["surface"], "won": 1}),
        pd.DataFrame({"ioc": m["l_ioc"], "surface": m["surface"], "won": 0})])
    rows = rows[rows["ioc"].isin(IOC_COUNTRY.keys()) & rows["surface"].isin(["Hard", "Clay", "Grass"])]
    rows["iso"] = rows["ioc"].map(lambda c: IOC_COUNTRY[c][0])          # LIB/LBN, TGO/TOG, YUG/SRB réunis
    rows["country"] = rows["ioc"].map(lambda c: IOC_COUNTRY[c][1])
    agg = rows.groupby(["iso", "country", "surface"])["won"].agg(["count", "sum"]).unstack("surface", fill_value=0)
    out = pd.DataFrame({f"{s.lower()}_{k}": agg[(c, s)] for s in ["Clay", "Hard", "Grass"]
                        for k, c in [("n", "count"), ("w", "sum")]}).reset_index()
    return out.sort_values("iso")


def prepare_year_top10() -> pd.DataFrame:
    """year_top10.csv : les 10 premiers du dernier classement ATP publié chaque année (1991-2025).

    Avec le pays du joueur (fichier atp_players), son code ISO pour la carte et son nom.
    """
    ranks = pd.concat((pd.read_csv(f) for f in sorted(SACKMANN.glob("atp_rankings_*.csv"))),
                      ignore_index=True).drop_duplicates(["ranking_date", "player"])
    ranks["year"] = ranks["ranking_date"] // 10000
    ranks = ranks[ranks["year"].between(FIRST_YEAR, 2025)]
    last = ranks.groupby("year")["ranking_date"].max()
    top = ranks[ranks["ranking_date"].isin(last.values) & (ranks["rank"] <= 10)]
    players = pd.read_csv(SACKMANN / "atp_players.csv", encoding_errors="replace", low_memory=False)
    players["name"] = (players["name_first"].fillna("") + " " + players["name_last"].fillna("")).str.strip()
    top = top.merge(players[["player_id", "name", "ioc"]], left_on="player", right_on="player_id", how="left")
    top["iso"] = top["ioc"].map(lambda c: IOC_COUNTRY.get(c, ("", ""))[0])
    top["ranking_date"] = pd.to_datetime(top["ranking_date"].astype(str), format="%Y%m%d").dt.strftime("%Y-%m-%d")
    return top[["year", "rank", "player_id", "name", "ioc", "iso", "ranking_date"]].sort_values(["year", "rank"])


PHOTOS = Path("web/img/players")
PHOTO_MIN_MATCHES = 50       # joueurs avec au moins 50 matchs dans atp_matches.csv
HEADERS = {"User-Agent": "TennisDataVizStudentProject/1.0 (educational, non-commercial)"}


def fetch(url: str, tries: int = 5) -> bytes:
    """Télécharge une adresse. Si le serveur répond « trop de requêtes » (429), on attend puis on réessaie."""
    for k in range(tries):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers=HEADERS), timeout=60) as r:
                return r.read()
        except urllib.error.HTTPError as e:
            if e.code != 429 or k == tries - 1:
                raise
            time.sleep(int(e.headers.get("Retry-After") or 0) or 5 * (k + 1))
    raise OSError(url)


def get_json(url: str, params: dict) -> dict:
    """Appelle une API web et renvoie sa réponse JSON."""
    return json.loads(fetch(url + "?" + urllib.parse.urlencode(params)))


def prepare_player_photos(atp_matches: pd.DataFrame) -> pd.DataFrame:
    """player_photos.csv : une photo par joueur, prise sur Wikimedia Commons.

    L'archive ATP donne l'identifiant Wikidata de chaque joueur (`wikidata_id`). Wikidata donne le nom
    de sa photo sur Commons (propriété P18), et Commons donne une vignette, l'auteur et la licence.
    Les vignettes sont enregistrées une fois pour toutes dans web/img/players/<player_id>.jpg :
    une photo déjà présente n'est pas retéléchargée, le site marche ensuite sans internet.
    """
    counts = pd.concat([atp_matches["w_id"], atp_matches["l_id"]]).value_counts()
    players = pd.read_csv(SACKMANN / "atp_players.csv", encoding_errors="replace", low_memory=False)
    players = players[players["player_id"].isin(counts[counts >= PHOTO_MIN_MATCHES].index)]
    players = players.dropna(subset=["wikidata_id"])
    players["name"] = (players["name_first"].fillna("") + " " + players["name_last"].fillna("")).str.strip()

    # 1. Wikidata : nom du fichier photo de chaque joueur, par paquets de 200
    files = {}
    ids = list(players["wikidata_id"])
    for i in range(0, len(ids), 200):
        query = ("SELECT ?item ?img WHERE { VALUES ?item { "
                 + " ".join(f"wd:{q}" for q in ids[i:i + 200]) + " } ?item wdt:P18 ?img }")
        res = get_json("https://query.wikidata.org/sparql", {"query": query, "format": "json"})
        for b in res["results"]["bindings"]:
            q = b["item"]["value"].split("/")[-1]
            files.setdefault(q, urllib.parse.unquote(b["img"]["value"].split("/")[-1]))
    players["file"] = players["wikidata_id"].map(files)
    players = players.dropna(subset=["file"])

    # 2. Commons : adresse de la vignette (300 px de large), auteur et licence, par paquets de 50
    info = {}
    names = list(players["file"])
    for i in range(0, len(names), 50):
        res = get_json("https://commons.wikimedia.org/w/api.php", {
            "action": "query", "format": "json", "prop": "imageinfo", "iiprop": "url|extmetadata",
            "iiurlwidth": 300, "titles": "|".join("File:" + f for f in names[i:i + 50])})
        for page in res["query"]["pages"].values():
            if "imageinfo" not in page:
                continue
            ii, meta = page["imageinfo"][0], page["imageinfo"][0].get("extmetadata", {})
            author = re.sub(r"<[^>]+>", "", meta.get("Artist", {}).get("value", "")).strip()
            info[page["title"].removeprefix("File:").replace(" ", "_")] = {
                "thumb": ii["thumburl"], "author": author,
                "licence": meta.get("LicenseShortName", {}).get("value", "")}
    players["file"] = players["file"].str.replace(" ", "_")
    players = players[players["file"].isin(info)]

    # 3. Téléchargement des vignettes manquantes (une photo qui échoue est simplement sautée)
    PHOTOS.mkdir(parents=True, exist_ok=True)
    for pid, f in zip(players["player_id"], players["file"]):
        path = PHOTOS / f"{pid}.jpg"
        if not path.exists():
            try:
                path.write_bytes(fetch(info[f]["thumb"]))
            except OSError as e:
                print(f"  photo de {pid} non téléchargée ({e})")
            time.sleep(0.5)   # pour ne pas surcharger le serveur
    players = players[[(PHOTOS / f"{pid}.jpg").exists() for pid in players["player_id"]]]

    players["photo"] = "img/players/" + players["player_id"].astype(str) + ".jpg"
    players["author"] = players["file"].map(lambda f: info[f]["author"])
    players["licence"] = players["file"].map(lambda f: info[f]["licence"])
    players["source"] = "https://commons.wikimedia.org/wiki/File:" + players["file"]
    return players[["player_id", "name", "wikidata_id", "photo", "author", "licence", "source"]]


# ---------------------------------------------------------------------------

GZIP = {"charting_points", "slam_points"}   # fichiers point par point, compressés (voir README)


def save(df: pd.DataFrame, name: str) -> None:
    path = OUT / (f"{name}.csv.gz" if name in GZIP else f"{name}.csv")
    df.to_csv(path, index=False, compression={"method": "gzip", "mtime": 0} if name in GZIP else None)
    print(f"{path} : {len(df):,} lignes, {path.stat().st_size / 1e6:.1f} Mo")


if __name__ == "__main__":
    OUT.mkdir(parents=True, exist_ok=True)
    for old in list(OUT.glob("*.csv")) + list(OUT.glob("*.csv.gz")):   # repart de zéro
        old.unlink()
    save(prepare_atp_matches(), "atp_matches")
    charting = prepare_charting()
    for name, df in charting.items():
        save(df, name)
    for name, df in prepare_slam().items():
        save(df, name)
    # Tables ajoutées (section 4)
    save(prepare_charting_player_info(charting["charting_matches"]), "charting_player_info")
    save(prepare_player_rankings(pd.read_csv(OUT / "atp_matches.csv")), "player_rankings")
    save(prepare_country_surface(pd.read_csv(OUT / "atp_matches.csv")), "country_surface")
    save(prepare_year_top10(), "year_top10")
    try:   # seule étape qui a besoin d'internet
        save(prepare_player_photos(pd.read_csv(OUT / "atp_matches.csv")), "player_photos")
    except OSError as e:
        print(f"player_photos : pas d'accès à internet ({e}), photos non mises à jour")
