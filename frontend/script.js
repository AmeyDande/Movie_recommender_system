// ==========================================
// CINEVERSE - MOVIE RECOMMENDATION WEBSITE
// ==========================================

// API connection
const API_BASE = "https://movie-recommender-system-qnvy.onrender.com";

// If your teammate runs the backend on your computer,
// replace the URL above with: http://127.0.0.1:8000


// ==========================================
// 1. GET HTML ELEMENTS
// ==========================================

const movieSearch = document.getElementById("movieSearch");
const searchBtn = document.getElementById("searchBtn");
const clearSearch = document.getElementById("clearSearch");
const searchResults = document.getElementById("searchResults");
const searchMessage = document.getElementById("searchMessage");

const selectedSection = document.getElementById("selectedSection");
const selectedPoster = document.getElementById("selectedPoster");
const selectedTitle = document.getElementById("selectedTitle");
const selectedYear = document.getElementById("selectedYear");
const changeMovieBtn = document.getElementById("changeMovieBtn");

const controlsSection = document.getElementById("controlsSection");
const recommendCount = document.getElementById("recommendCount");
const recommendBtn = document.getElementById("recommendBtn");

const recommendations = document.getElementById("recommendations");
const recommendationSubtitle = document.getElementById("recommendationSubtitle");
const loadingMessage = document.getElementById("loadingMessage");
const movieGrid = document.getElementById("movieGrid");
const emptyState = document.getElementById("emptyState");
const errorMessage = document.getElementById("errorMessage");

const loginDialog = document.getElementById("loginDialog");
const openLogin = document.getElementById("openLogin");
const closeLogin = document.getElementById("closeLogin");
const loginForm = document.getElementById("loginForm");
const loginEmail = document.getElementById("loginEmail");
const loginPassword = document.getElementById("loginPassword");
const togglePassword = document.getElementById("togglePassword");
const loginStatus = document.getElementById("loginStatus");
const continueAsGuest = document.getElementById("continueAsGuest");


// ==========================================
// 2. STORE SELECTED MOVIE
// ==========================================

let selectedMovie = null;
let searchTimer = null;
let lastFocusedElement = null;
const posterCache = new Map();


// ==========================================
// 3. HELPER FUNCTIONS
// ==========================================

// Display a message below the search box
function showSearchMessage(message) {
    searchMessage.textContent = message;
}

// Hide the search suggestions
function hideSearchResults() {
    searchResults.innerHTML = "";
    searchResults.hidden = true;
}

// Get a list of movies from different possible API response formats
function getMovieList(data) {
    if (Array.isArray(data)) {
        return data;
    }

    return (
        data.results ||
        data.movies ||
        data.suggestions ||
        data.matches ||
        data.data ||
        []
    );
}

function normalizeTitle(title) {
    return String(title || "")
        .normalize("NFKD")
        .replace(/[\u0300-\u036f]/g, "")
        .toLowerCase()
        .replace(/[^a-z0-9]/g, "");
}

function titleSimilarity(first, second) {
    const left = normalizeTitle(first);
    const right = normalizeTitle(second);
    if (!left || !right) return 0;

    let previousRow = Array.from({ length: right.length + 1 }, (_, index) => index);
    for (let leftIndex = 1; leftIndex <= left.length; leftIndex += 1) {
        const currentRow = [leftIndex];
        for (let rightIndex = 1; rightIndex <= right.length; rightIndex += 1) {
            const substitutionCost = left[leftIndex - 1] === right[rightIndex - 1] ? 0 : 1;
            currentRow[rightIndex] = Math.min(
                currentRow[rightIndex - 1] + 1,
                previousRow[rightIndex] + 1,
                previousRow[rightIndex - 1] + substitutionCost
            );
        }
        previousRow = currentRow;
    }

    return 1 - previousRow[right.length] / Math.max(left.length, right.length);
}

async function getPosterUrl(movie) {
    const title = movie && movie.title;
    if (!title) return null;

    const cacheKey = `${normalizeTitle(title)}:${movie.year || ""}`;
    if (!posterCache.has(cacheKey)) {
        const posterRequest = fetch(
            `https://v3-cinemeta.strem.io/catalog/movie/top/search=${encodeURIComponent(title)}.json`
        )
            .then((response) => {
                if (!response.ok) {
                    throw new Error(`Poster lookup failed (${response.status}).`);
                }
                return response.json();
            })
            .then((data) => {
                const matches = (data.metas || []).filter((item) => item.poster);
                const movieYear = movie.year == null ? "" : String(movie.year);
                const exactMatches = matches.filter(
                    (item) => normalizeTitle(item.name) === normalizeTitle(title)
                );
                let match = exactMatches.find((item) => {
                    const releaseYear = String(item.releaseInfo || "").match(/\d{4}/);
                    return movieYear && releaseYear && releaseYear[0] === movieYear;
                });

                if (!match && movieYear) {
                    const closestMatch = matches
                        .filter((item) => {
                            const releaseYear = String(item.releaseInfo || "").match(/\d{4}/);
                            return releaseYear && releaseYear[0] === movieYear;
                        })
                        .map((item) => ({
                            item,
                            similarity: titleSimilarity(title, item.name)
                        }))
                        .sort((first, second) => second.similarity - first.similarity)[0];

                    if (closestMatch && closestMatch.similarity >= 0.8) {
                        match = closestMatch.item;
                    }
                }

                if (!match) {
                    match = exactMatches[0];
                }

                return match ? {
                    poster: match.poster.replace("/small/", "/medium/"),
                    background: (match.background || match.poster).replace("/small/", "/medium/")
                } : null;
            });

        posterCache.set(cacheKey, posterRequest);
    }

    try {
        return await posterCache.get(cacheKey);
    } catch (error) {
        posterCache.delete(cacheKey);
        console.warn(`Poster unavailable for "${title}":`, error);
        return null;
    }
}

function loadPoster(image, movie) {
    getPosterUrl(movie).then((poster) => {
        const posterUrl = poster && image.dataset.posterKind === "background"
            ? poster.background
            : poster && poster.poster;
        if (!posterUrl) return;

        image.addEventListener("load", () => {
            if (image.parentElement.classList.contains("selected-poster") ||
                image.parentElement.classList.contains("movie-poster")) {
                image.parentElement.replaceChildren(image);
            }
        }, { once: true });
        image.addEventListener("error", () => {
            image.removeAttribute("src");
            image.hidden = true;
        }, { once: true });
        image.src = posterUrl;
    });
}

function initializeStaticPosters() {
    document.querySelectorAll(".poster-image[data-poster-title]").forEach((image) => {
        loadPoster(image, {
            title: image.dataset.posterTitle,
            year: image.dataset.posterYear
        });
    });
}


// ==========================================
// 4. SEARCH FOR MOVIES
// ==========================================

async function searchMovies() {
    const query = movieSearch.value.trim();

    hideSearchResults();
    showSearchMessage("");

    if (query.length < 2) {
        showSearchMessage("Enter at least 2 characters to search.");
        return;
    }

    showSearchMessage("Searching for movies...");

    try {
        const response = await fetch(
            `${API_BASE}/search?q=${encodeURIComponent(query)}`
        );

        if (!response.ok) {
            throw new Error("Movie search failed.");
        }

        const data = await response.json();
        const movies = getMovieList(data);

        displaySearchResults(movies);

    } catch (error) {
        console.error("Search error:", error);
        showSearchMessage(
            "Unable to connect to the movie server. Please try again."
        );
    }
}


// ==========================================
// 5. DISPLAY SEARCH SUGGESTIONS
// ==========================================

function displaySearchResults(movies) {
    searchResults.innerHTML = "";

    if (!movies || movies.length === 0) {
        showSearchMessage("No matching movies found. Try another title.");
        return;
    }

    showSearchMessage("Select a movie from the suggestions.");

    movies.forEach((movie) => {
        const title = typeof movie === "string"
            ? movie
            : movie.title;

        const year = typeof movie === "object"
            ? movie.year
            : "";

        if (!title) return;

        const suggestion = document.createElement("button");
        suggestion.type = "button";
        suggestion.className = "search-result-item";

        const titleText = document.createElement("span");
        titleText.textContent = title;

        const yearText = document.createElement("span");
        yearText.className = "search-result-year";
        yearText.textContent = year ? `(${year})` : "";

        suggestion.append(titleText, yearText);

        suggestion.addEventListener("click", () => {
            selectMovie({
                title: title,
                year: year
            });
        });

        searchResults.appendChild(suggestion);
    });

    searchResults.hidden = false;
}


// ==========================================
// 6. SELECT A MOVIE
// ==========================================

function selectMovie(movie) {
    selectedMovie = movie;

    selectedTitle.textContent = movie.title;
    selectedYear.textContent = movie.year
        ? `Released in ${movie.year}`
        : "";

    selectedPoster.replaceChildren(document.createTextNode("🎬"));
    const selectedPosterImage = document.createElement("img");
    selectedPosterImage.alt = `${movie.title} poster`;
    selectedPoster.appendChild(selectedPosterImage);
    loadPoster(selectedPosterImage, movie);

    selectedSection.hidden = false;
    controlsSection.hidden = false;

    recommendations.hidden = true;
    movieGrid.innerHTML = "";

    hideSearchResults();
    showSearchMessage("");

    selectedSection.scrollIntoView({
        behavior: "smooth",
        block: "center"
    });
}


// ==========================================
// 7. CLEAR SEARCH / CHANGE MOVIE
// ==========================================

function resetMovieSelection() {
    selectedMovie = null;

    movieSearch.value = "";

    selectedSection.hidden = true;
    controlsSection.hidden = true;
    recommendations.hidden = true;

    movieGrid.innerHTML = "";

    hideSearchResults();
    showSearchMessage("");

    movieSearch.focus();
}

function showLoginDialog() {
    lastFocusedElement = document.activeElement;
    loginDialog.hidden = false;
    document.body.classList.add("dialog-open");
    loginEmail.focus();
}

function hideLoginDialog() {
    loginDialog.hidden = true;
    document.body.classList.remove("dialog-open");
    loginForm.reset();
    loginPassword.type = "password";
    togglePassword.textContent = "Show";
    togglePassword.setAttribute("aria-label", "Show password");
    togglePassword.setAttribute("aria-pressed", "false");
    loginStatus.textContent = "";

    if (lastFocusedElement instanceof HTMLElement) {
        lastFocusedElement.focus();
    }
}

openLogin.addEventListener("click", showLoginDialog);
closeLogin.addEventListener("click", hideLoginDialog);
continueAsGuest.addEventListener("click", hideLoginDialog);

loginDialog.addEventListener("click", (event) => {
    if (event.target === loginDialog) {
        hideLoginDialog();
    }
});

togglePassword.addEventListener("click", () => {
    const showPassword = loginPassword.type === "password";
    loginPassword.type = showPassword ? "text" : "password";
    togglePassword.textContent = showPassword ? "Hide" : "Show";
    togglePassword.setAttribute("aria-label", showPassword ? "Hide password" : "Show password");
    togglePassword.setAttribute("aria-pressed", String(showPassword));
});

loginForm.addEventListener("submit", (event) => {
    event.preventDefault();
    loginStatus.textContent = "Sign-in is not connected. Your details were not sent or saved.";
});

document.addEventListener("keydown", (event) => {
    if (loginDialog.hidden) return;

    if (event.key === "Escape") {
        hideLoginDialog();
        return;
    }

    if (event.key !== "Tab") return;
    const focusableElements = loginDialog.querySelectorAll("button, input");
    const firstElement = focusableElements[0];
    const lastElement = focusableElements[focusableElements.length - 1];

    if (event.shiftKey && document.activeElement === firstElement) {
        event.preventDefault();
        lastElement.focus();
    } else if (!event.shiftKey && document.activeElement === lastElement) {
        event.preventDefault();
        firstElement.focus();
    }
});

clearSearch.addEventListener("click", () => {
    movieSearch.value = "";
    clearSearch.classList.remove("visible");
    hideSearchResults();
    showSearchMessage("");
    movieSearch.focus();
});

changeMovieBtn.addEventListener("click", resetMovieSelection);


// ==========================================
// 8. GET MOVIE RECOMMENDATIONS
// ==========================================

async function getRecommendations() {
    if (!selectedMovie) {
        alert("Please select a movie first.");
        return;
    }

    const numberOfMovies = Number(recommendCount.value);

    recommendations.hidden = false;
    loadingMessage.hidden = false;
    emptyState.hidden = true;
    errorMessage.hidden = true;
    movieGrid.innerHTML = "";

    recommendationSubtitle.textContent =
        `Movies similar to ${selectedMovie.title}`;

    recommendBtn.disabled = true;
    recommendBtn.textContent = "Finding Movies...";

    try {
        const response = await fetch(`${API_BASE}/recommend`, {
            method: "POST",
            headers: {
                "Content-Type": "application/json"
            },
            body: JSON.stringify({
                title: selectedMovie.title,
                year: selectedMovie.year,
                n: numberOfMovies
            })
        });

        const data = await response.json();

        if (!response.ok) {
            const detail = data.detail;
            throw new Error(
                typeof detail === "string"
                    ? detail
                    : detail && detail.message
                        ? detail.message
                        : "Unable to get recommendations."
            );
        }

        if (!Array.isArray(data.recommendations)) {
            throw new Error("The recommendation service returned an invalid response.");
        }

        const movies = data.recommendations.slice(0, numberOfMovies);

        loadingMessage.hidden = true;

        if (movies.length === 0) {
            emptyState.hidden = false;
            return;
        }

        displayRecommendations(movies);

    } catch (error) {
        console.error("Recommendation error:", error);

        loadingMessage.hidden = true;
        errorMessage.hidden = false;
        errorMessage.textContent =
            error.message || "Something went wrong. Please try again.";

    } finally {
        recommendBtn.disabled = false;
        recommendBtn.textContent = "Find recommendations";
    }
}


// ==========================================
// 9. DISPLAY RECOMMENDED MOVIE CARDS
// ==========================================

function displayRecommendations(movies) {
    movieGrid.innerHTML = "";

    movies.forEach((movie, index) => {
        const card = document.createElement("article");
        card.className = "movie-card";

        const poster = document.createElement("div");
        poster.className = "movie-poster";
        poster.classList.add("poster-frame");
        poster.textContent = "🎬";
        const posterImage = document.createElement("img");
        posterImage.alt = `${movie.title || "Movie"} poster`;
        posterImage.loading = "lazy";
        poster.appendChild(posterImage);
        loadPoster(posterImage, movie);

        const movieInfo = document.createElement("div");
        movieInfo.className = "movie-info";

        const movieTitle = document.createElement("h3");
        movieTitle.textContent = movie.title || "Unknown Movie";

        const year = document.createElement("p");
        year.className = "movie-year";
        year.textContent = movie.year || "Year unavailable";

        const genres = document.createElement("p");
        genres.className = "movie-genres";

        const genreText = Array.isArray(movie.genres)
            ? movie.genres.join(" • ")
            : movie.genres || "Genre unavailable";

        genres.textContent = genreText;

        const rating = document.createElement("p");
        rating.className = "movie-rating";

        rating.textContent = movie.vote_average != null
            ? `⭐ ${Number(movie.vote_average).toFixed(1)} / 10`
            : "⭐ Rating unavailable";

        const similarity = document.createElement("p");
        similarity.className = "movie-similarity";

        similarity.textContent = movie.similarity != null
            ? `Match score: ${(Number(movie.similarity) * 100).toFixed(1)}%`
            : `Recommendation ${index + 1}`;

        movieInfo.append(
            movieTitle,
            year,
            genres,
            rating,
            similarity
        );

        card.append(poster, movieInfo);
        movieGrid.appendChild(card);
    });

    recommendations.scrollIntoView({
        behavior: "smooth",
        block: "start"
    });
}


// ==========================================
// 10. EVENT LISTENERS
// ==========================================

// Search automatically while typing
movieSearch.addEventListener("input", () => {
    clearTimeout(searchTimer);

    const query = movieSearch.value.trim();
    clearSearch.classList.toggle("visible", query.length > 0);

    if (query.length < 2) {
        hideSearchResults();
        showSearchMessage("");
        return;
    }

    searchTimer = setTimeout(searchMovies, 400);
});

// Search when the search button is clicked
searchBtn.addEventListener("click", searchMovies);

// Search when Enter is pressed
movieSearch.addEventListener("keydown", (event) => {
    if (event.key === "Enter") {
        clearTimeout(searchTimer);
        searchMovies();
    }
});

// Get recommendations when button is clicked
recommendBtn.addEventListener("click", getRecommendations);

document.querySelectorAll(".movie-tile, .quick-pick, .featured-pick").forEach((button) => {
    button.addEventListener("click", () => {
        const year = Number(button.dataset.year);
        selectMovie({
            title: button.dataset.title,
            year: Number.isFinite(year) && year > 0 ? year : null
        });
    });
});

// ==========================================
// 11. INITIAL MESSAGE
// ==========================================

initializeStaticPosters();
console.log("CINEVERSE JavaScript loaded successfully!");

